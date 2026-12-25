import { describe, expect, it } from 'vitest';
import {
  buildDefaultApiDetail,
  buildQuickRequestTemplate,
} from '../src/renderer/src/utils/apiFactories';

describe('apiFactories', () => {
  it('HTTP 接口默认详情使用空参数与 none 请求体', () => {
    const api = buildDefaultApiDetail({
      id: 'api-1',
      projectId: 'proj-1',
      parentId: 'fld-1',
      targetType: 'api',
      name: '新建接口',
      url: '/users',
      sort: 1000,
    });

    expect(api.target_id).toBe('api-1');
    expect(api.parent_id).toBe('fld-1');
    expect(api.project_id).toBe('proj-1');
    expect(api.target_type).toBe('api');
    expect(api.method).toBe('GET');
    expect(api.request.query.parameter).toEqual([]);
    expect(api.request.header.parameter).toEqual([]);
    expect(api.request.body.mode).toBe('none');
    expect(api.websocket).toBeUndefined();
    expect(api.mqtt).toBeUndefined();
  });

  it('SSE 接口默认附带 Accept: text/event-stream 请求头', () => {
    const api = buildDefaultApiDetail({
      id: 'sse-1',
      projectId: 'proj-1',
      parentId: '0',
      targetType: 'sse',
      name: '新建 SSE',
      url: '/api/stream',
      sort: 0,
    });

    expect(api.target_type).toBe('sse');
    expect(api.request.header.parameter).toHaveLength(1);
    expect(api.request.header.parameter![0]).toMatchObject({
      key: 'Accept',
      value: 'text/event-stream',
      is_checked: 1,
    });
  });

  it('WebSocket 与 MQTT 模板附带对应专属配置', () => {
    const ws = buildDefaultApiDetail({
      id: 'ws-1',
      projectId: 'proj-1',
      parentId: '0',
      targetType: 'websocket',
      name: '新建 WebSocket',
      url: '/ws',
      sort: 0,
    });
    expect(ws.websocket).toBeDefined();
    expect(ws.websocket?.heartbeat.enabled).toBe(false);
    expect(ws.mqtt).toBeUndefined();

    const mqtt = buildDefaultApiDetail({
      id: 'mqtt-1',
      projectId: 'proj-1',
      parentId: '0',
      targetType: 'mqtt',
      name: '新建 MQTT',
      url: 'mqtt://broker.emqx.io:1883',
      sort: 0,
    });
    expect(mqtt.mqtt).toBeDefined();
    expect(mqtt.mqtt?.subscriptions).toHaveLength(1);
    expect(mqtt.mqtt?.clientId.startsWith('apilite-')).toBe(true);
    expect(mqtt.websocket).toBeUndefined();
  });

  it('快捷请求模板按类型生成不同的 ID 前缀、名称与默认 URL', () => {
    const cases = [
      { type: 'api' as const, prefix: 'api-quick-', url: '' },
      { type: 'sse' as const, prefix: 'sse-quick-', url: '/api/stream' },
      { type: 'websocket' as const, prefix: 'ws-quick-', url: '/ws' },
      { type: 'mqtt' as const, prefix: 'mqtt-quick-', url: 'mqtt://broker.emqx.io:1883' },
    ];

    for (const c of cases) {
      const tpl = buildQuickRequestTemplate(c.type, 'proj-1', 42);
      expect(tpl.id.startsWith(c.prefix)).toBe(true);
      expect(tpl.url).toBe(c.url);
      expect(tpl.api.target_id).toBe(tpl.id);
      expect(tpl.api.target_type).toBe(c.type);
      expect(tpl.api.project_id).toBe('proj-1');
      expect(tpl.api.parent_id).toBe('0');
      expect(tpl.api.sort).toBe(42);
      expect(tpl.name).toBe(tpl.api.name);
    }
  });
});
