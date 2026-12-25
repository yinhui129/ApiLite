import { ApiDetail, ApiTreeNode, KeyValueItem } from './types';

interface PostmanRequest {
  method: string;
  header: { key: string; value: string; description?: string; disabled?: boolean }[];
  url: { raw: string; query?: { key: string; value: string; description?: string; disabled?: boolean }[] };
  body?: any;
  auth?: any;
  description?: string;
}

interface PostmanItem {
  name: string;
  item?: PostmanItem[];
  request?: PostmanRequest;
  response?: any[];
}

function isChecked(item: KeyValueItem): boolean {
  if (!item) return false;
  return item.is_checked === undefined || Number(item.is_checked) === 1;
}

function pairList(items?: KeyValueItem[]) {
  return (items || [])
    .filter((it) => it && it.key)
    .map((it) => ({
      key: it.key,
      value: it.value !== undefined && it.value !== null ? String(it.value) : '',
      ...(it.description ? { description: it.description } : {}),
      ...(isChecked(it) ? {} : { disabled: true }),
    }));
}

function pickRawBody(body: ApiDetail['request']['body'] | undefined): string {
  if (!body) return '';
  if (body.mode === 'json') return body.raw_json ?? body.raw ?? '';
  if (body.mode === 'msgpack') return body.msgpack_raw ?? body.raw ?? '';
  if (body.mode === 'raw') {
    if (body.raw_type === 'xml') return body.raw_xml ?? body.raw ?? '';
    if (body.raw_type === 'text') return body.raw_text ?? body.raw ?? '';
    return body.raw_json ?? body.raw ?? '';
  }
  return body.raw ?? '';
}

function buildBody(body: ApiDetail['request']['body'] | undefined) {
  if (!body || body.mode === 'none') return undefined;

  if (body.mode === 'json') {
    return {
      mode: 'raw',
      raw: pickRawBody(body),
      options: { raw: { language: 'json' } },
    };
  }

  if (body.mode === 'raw') {
    const language =
      body.raw_type === 'xml' ? 'xml' : body.raw_type === 'text' ? 'text' : 'json';
    return {
      mode: 'raw',
      raw: pickRawBody(body),
      options: { raw: { language } },
    };
  }

  if (body.mode === 'urlencoded') {
    return { mode: 'urlencoded', urlencoded: pairList(body.urlencoded || body.parameter) };
  }

  if (body.mode === 'form-data') {
    return {
      mode: 'formdata',
      formdata: (body.parameter || [])
        .filter((it) => it && it.key)
        .map((it) => ({
          key: it.key,
          value: it.type === 'file' ? undefined : String(it.value ?? ''),
          type: it.type === 'file' ? 'file' : 'text',
          ...(it.type === 'file' && it.file_path ? { src: it.file_path } : {}),
          ...(isChecked(it) ? {} : { disabled: true }),
        })),
    };
  }

  if (body.mode === 'msgpack') {
    return {
      mode: 'raw',
      raw: pickRawBody(body),
      options: { raw: { language: 'text' } },
    };
  }

  if (body.mode === 'binary' && body.binary_file) {
    return {
      mode: 'formdata',
      formdata: [{ key: 'file', type: 'file', src: body.binary_file }],
    };
  }

  return undefined;
}

function buildAuth(auth: ApiDetail['request']['auth'] | undefined) {
  if (!auth || auth.type === 'none' || auth.type === 'inherit') return undefined;
  if (auth.type === 'bearer') {
    return {
      type: 'bearer',
      bearer: [{ key: 'token', value: auth.bearer?.token || '', type: 'string' }],
    };
  }
  if (auth.type === 'basic') {
    return {
      type: 'basic',
      basic: [
        { key: 'username', value: auth.basic?.username || '', type: 'string' },
        { key: 'password', value: auth.basic?.password || '', type: 'string' },
      ],
    };
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      apikey: [
        { key: 'key', value: auth.apikey?.key || '', type: 'string' },
        { key: 'value', value: auth.apikey?.value || '', type: 'string' },
        { key: 'in', value: auth.apikey?.in === 'query' ? 'query' : 'header', type: 'string' },
      ],
    };
  }
  return undefined;
}

function buildRequest(api: ApiDetail): PostmanRequest {
  const checkedQuery = (api.request?.query?.parameter || []).filter(
    (it) => it && it.key && isChecked(it)
  );
  const queryString = checkedQuery
    .map((it) => `${encodeURIComponent(it.key)}=${encodeURIComponent(String(it.value ?? ''))}`)
    .join('&');
  const baseUrl = api.url || '';
  const raw = queryString ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${queryString}` : baseUrl;

  const request: PostmanRequest = {
    method: (api.method || 'GET').toUpperCase(),
    header: pairList(api.request?.header?.parameter),
    url: {
      raw,
      ...(checkedQuery.length > 0 ? { query: pairList(api.request?.query?.parameter) } : {}),
    },
  };

  const body = buildBody(api.request?.body);
  if (body) request.body = body;

  const auth = buildAuth(api.request?.auth);
  if (auth) request.auth = auth;

  if (api.description) request.description = api.description;

  return request;
}

const TYPE_NOTE: Record<string, string> = {
  sse: '【SSE 流式接口】Postman 不支持原生 SSE，此处按普通 HTTP 请求导出。',
  websocket: '【WebSocket 接口】Postman 不支持原生 WebSocket 集合，此处仅导出连接地址。',
  mqtt: '【MQTT 连接】Postman 不支持原生 MQTT，此处仅导出 Broker 地址。',
};

export class PostmanExporter {
  /**
   * 将当前项目的目录树与接口详情导出为 Postman Collection v2.1 JSON 对象
   */
  public static buildCollection(params: {
    projectName: string;
    tree: ApiTreeNode[];
    details: Record<string, ApiDetail>;
  }): any {
    const { projectName, tree, details } = params;

    const childrenOf = (parentId: string) =>
      (tree || [])
        .filter((n) => (n.parent_id || '0') === parentId)
        .sort((a, b) => (a.sort || 0) - (b.sort || 0));

    const buildItems = (parentId: string): PostmanItem[] => {
      const items: PostmanItem[] = [];
      for (const node of childrenOf(parentId)) {
        if (node.target_type === 'folder') {
          items.push({ name: node.name || '未命名目录', item: buildItems(node.target_id) });
          continue;
        }

        const detail = details[node.target_id];
        if (!detail) {
          items.push({
            name: node.name || '未命名接口',
            request: {
              method: (node.method || 'GET').toString(),
              header: [],
              url: { raw: node.url || '' },
            },
          });
          continue;
        }

        const request = buildRequest(detail);
        if (node.target_type !== 'api') {
          const note = TYPE_NOTE[node.target_type] || '';
          request.description = [note, request.description].filter(Boolean).join('\n\n');
        }

        items.push({ name: detail.name || node.name || '未命名接口', request, response: [] });
      }
      return items;
    };

    return {
      info: {
        _postman_id: `apilite-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: projectName || 'ApiLite 项目',
        description: '由 ApiLite 导出的 Postman Collection v2.1',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      },
      item: buildItems('0'),
    };
  }
}
