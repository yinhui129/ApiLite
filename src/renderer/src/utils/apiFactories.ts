import { ApiDetail, HttpMethod } from '../../../common/types';

export type QuickRequestType = 'api' | 'sse' | 'websocket' | 'mqtt';

export interface QuickRequestTemplate {
  id: string;
  name: string;
  method: HttpMethod;
  url: string;
  api: ApiDetail;
}

/**
 * 构建新建接口 / 快捷请求的默认详情对象。
 * 用于侧边栏“新建接口”和标签栏“新建快捷请求”，避免两处模板重复维护。
 */
export function buildDefaultApiDetail(params: {
  id: string;
  projectId: string;
  parentId: string;
  targetType: QuickRequestType;
  name: string;
  url: string;
  sort: number;
  method?: HttpMethod;
}): ApiDetail {
  const { id, projectId, parentId, targetType, name, url, sort, method = 'GET' } = params;
  const timestamp = Date.now().toString(36);

  return {
    target_id: id,
    parent_id: parentId,
    project_id: projectId,
    target_type: targetType,
    name,
    method,
    url,
    sort,
    status: 1,
    request: {
      query: { parameter: [] },
      header: {
        parameter:
          targetType === 'sse'
            ? [
                {
                  param_id: `p-acc-${timestamp}`,
                  is_checked: 1,
                  type: 'string',
                  key: 'Accept',
                  value: 'text/event-stream',
                },
              ]
            : [],
      },
      body: { mode: 'none' },
      auth: { type: 'none' },
    },
    ...(targetType === 'websocket'
      ? {
          websocket: {
            protocols: '',
            heartbeat: {
              enabled: false,
              interval: 30,
              message: 'ping',
            },
            messageDraft: '{\n  "action": "ping"\n}',
            messageMode: 'json' as const,
          },
        }
      : {}),
    ...(targetType === 'mqtt'
      ? {
          mqtt: {
            clientId: `apilite-${Math.random().toString(36).slice(2, 8)}`,
            keepAlive: 60,
            cleanSession: true as const,
            subscriptions: [{ topic: 'test/topic', qos: 0 }],
            publishTopic: 'test/topic',
            publishPayload: '{\n  "hello": "mqtt"\n}',
            publishQos: 0,
            publishRetain: false,
          },
        }
      : {}),
  };
}

/**
 * 新建快捷请求（未保存到项目树）的命名、URL 与 ID 前缀规则。
 */
export function buildQuickRequestTemplate(
  targetType: QuickRequestType,
  projectId: string,
  sort: number
): QuickRequestTemplate {
  const prefix =
    targetType === 'sse'
      ? 'sse-quick'
      : targetType === 'websocket'
      ? 'ws-quick'
      : targetType === 'mqtt'
      ? 'mqtt-quick'
      : 'api-quick';
  const id = `${prefix}-${Date.now().toString(36)}`;

  let name = '未命名快捷请求';
  let url = '';
  if (targetType === 'sse') {
    name = '未命名 SSE 请求';
    url = '/api/stream';
  } else if (targetType === 'websocket') {
    name = '未命名 WebSocket';
    url = '/ws';
  } else if (targetType === 'mqtt') {
    name = '未命名 MQTT 连接';
    url = 'mqtt://broker.emqx.io:1883';
  }

  return {
    id,
    name,
    method: 'GET',
    url,
    api: buildDefaultApiDetail({
      id,
      projectId,
      parentId: '0',
      targetType,
      name,
      url,
      sort,
      method: 'GET',
    }),
  };
}
