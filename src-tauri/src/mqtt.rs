use rumqttc::{AsyncClient, Event, Incoming, MqttOptions, QoS, TlsConfiguration, Transport};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::Mutex;

pub struct MqttHandle {
    pub client: AsyncClient,
}

pub type MqttConns = Arc<Mutex<HashMap<String, MqttHandle>>>;

#[derive(Debug, Clone, Deserialize)]
pub struct MqttConnectOptions {
    pub url: String,
    #[serde(rename = "clientId")]
    pub client_id: String,
    pub username: Option<String>,
    pub password: Option<String>,
    #[serde(rename = "keepAlive")]
    pub keep_alive: Option<u64>,
    #[serde(rename = "cleanSession")]
    pub clean_session: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MqttEventPayload {
    Connected,
    Message {
        topic: String,
        payload: String,
        qos: u8,
        retain: bool,
    },
    Disconnected {
        reason: String,
    },
    Error {
        message: String,
    },
}

fn emit(app: &AppHandle, conn_id: &str, payload: MqttEventPayload) {
    let _ = app.emit(&format!("mqtt:event:{}", conn_id), payload);
}

/// 解析 mqtt://host:port 或 mqtts://host:port（缺省 mqtt 1883 / mqtts 8883）
pub fn parse_broker_url(url: &str) -> Result<(String, u16, bool), String> {
    let raw = url.trim();
    if raw.is_empty() {
        return Err("请填写 Broker 地址，例如 mqtt://broker.emqx.io:1883".to_string());
    }

    let (tls, rest) = if let Some(r) = raw.strip_prefix("mqtts://") {
        (true, r)
    } else if let Some(r) = raw.strip_prefix("mqtt://") {
        (false, r)
    } else if let Some(r) = raw.strip_prefix("tls://") {
        (true, r)
    } else if let Some(r) = raw.strip_prefix("ws://").or_else(|| raw.strip_prefix("wss://")) {
        return Err(format!("暂不支持 WebSocket 方式接入 MQTT: {}", r));
    } else {
        (false, raw)
    };

    let host_port = rest.split('/').next().unwrap_or(rest);
    if host_port.is_empty() {
        return Err("Broker 地址缺少主机名".to_string());
    }

    match host_port.rsplit_once(':') {
        Some((host, port)) if !host.is_empty() && port.parse::<u16>().is_ok() => {
            Ok((host.to_string(), port.parse::<u16>().unwrap(), tls))
        }
        _ => Ok((
            host_port.to_string(),
            if tls { 8883 } else { 1883 },
            tls,
        )),
    }
}

pub fn qos_from_u8(qos: u8) -> QoS {
    match qos {
        0 => QoS::AtMostOnce,
        1 => QoS::AtLeastOnce,
        _ => QoS::ExactlyOnce,
    }
}

pub async fn connect_mqtt(
    app: AppHandle,
    conn_id: String,
    options: MqttConnectOptions,
    conns: MqttConns,
) {
    let (host, port, tls) = match parse_broker_url(&options.url) {
        Ok(v) => v,
        Err(e) => {
            emit(&app, &conn_id, MqttEventPayload::Error { message: e.clone() });
            emit(&app, &conn_id, MqttEventPayload::Disconnected { reason: e });
            return;
        }
    };

    let client_id = if options.client_id.trim().is_empty() {
        format!("apilite-{}", std::process::id())
    } else {
        options.client_id.clone()
    };

    let mut mqtt_options = MqttOptions::new(client_id, host, port);
    mqtt_options.set_keep_alive(Duration::from_secs(options.keep_alive.unwrap_or(60).max(5)));
    mqtt_options.set_clean_session(options.clean_session.unwrap_or(true));

    if let Some(username) = options.username.as_deref() {
        if !username.is_empty() {
            mqtt_options.set_credentials(username, options.password.clone().unwrap_or_default());
        }
    }

    if tls {
        mqtt_options.set_transport(Transport::tls_with_config(TlsConfiguration::default()));
    }

    let (client, mut eventloop) = AsyncClient::new(mqtt_options, 200);

    {
        let mut map = conns.lock().await;
        map.insert(conn_id.clone(), MqttHandle { client: client.clone() });
    }

    let disconnect_reason: String = loop {
        match eventloop.poll().await {
            Ok(Event::Incoming(Incoming::ConnAck(_))) => {
                emit(&app, &conn_id, MqttEventPayload::Connected);
            }
            Ok(Event::Incoming(Incoming::Publish(publish))) => {
                emit(
                    &app,
                    &conn_id,
                    MqttEventPayload::Message {
                        topic: publish.topic.clone(),
                        payload: String::from_utf8_lossy(&publish.payload).into_owned(),
                        qos: publish.qos as u8,
                        retain: publish.retain,
                    },
                );
            }
            Ok(Event::Incoming(Incoming::Disconnect)) => {
                break "服务端主动断开连接".to_string();
            }
            Ok(_) => {}
            Err(e) => {
                let message = e.to_string();
                emit(&app, &conn_id, MqttEventPayload::Error { message: message.clone() });
                break message;
            }
        }
    };

    {
        let mut map = conns.lock().await;
        map.remove(&conn_id);
    }
    let _ = client.disconnect().await;
    emit(&app, &conn_id, MqttEventPayload::Disconnected { reason: disconnect_reason });
}
