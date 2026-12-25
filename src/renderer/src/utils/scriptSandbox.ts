import { TestResult } from '../../../common/types';

export interface ScriptExecutionContext {
  env: Record<string, string>;
  globals: Record<string, string>;
}

export interface PreScriptResult {
  env: Record<string, string>;
  globals: Record<string, string>;
  logs: string[];
}

export interface TestScriptResponse {
  code: number;
  responseTime: number;
  responseSize: number;
  rawText: string;
  data: any;
}

export interface TestScriptResult {
  tests: TestResult[];
  env: Record<string, string>;
  globals: Record<string, string>;
  logs: string[];
}

function buildSandboxPrelude(): string {
  return `
    const logs = [];
    const tests = [];
    const envMap = Object.assign({}, __ctx.env || {});
    const globalsMap = Object.assign({}, __ctx.globals || {});
    const __console = {
      log: (...args) => logs.push(args.map((a) => (typeof a === 'object' && a !== null ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args) => logs.push('[WARN] ' + args.map((a) => String(a)).join(' ')),
      error: (...args) => logs.push('[ERROR] ' + args.map((a) => String(a)).join(' ')),
    };
    const __response = __ctx.response || null;
    const __createExpect = (actual) => {
      const assertions = { to: {} };
      const wrapMatchers = (target, isNegated) => {
        target.equal = target.eql = (expected) => {
          const pass = isNegated ? actual != expected : actual == expected;
          if (!pass) throw new Error('Assertion failed: expected ' + actual + ' to ' + (isNegated ? 'not ' : '') + 'equal ' + expected);
        };
        target.below = (expected) => {
          const pass = isNegated ? actual >= expected : actual < expected;
          if (!pass) throw new Error('Assertion failed: expected ' + actual + ' to ' + (isNegated ? 'not ' : '') + 'be below ' + expected);
        };
        target.above = (expected) => {
          const pass = isNegated ? actual <= expected : actual > expected;
          if (!pass) throw new Error('Assertion failed: expected ' + actual + ' to ' + (isNegated ? 'not ' : '') + 'be above ' + expected);
        };
        target.be = {
          below: target.below,
          above: target.above,
          a: (typeStr) => {
            const actualType = typeof actual;
            if (actualType !== typeStr) throw new Error('Assertion failed: expected type ' + actualType + ' to be ' + typeStr);
          },
          true: () => {
            if (actual !== true) throw new Error('Assertion failed: expected ' + actual + ' to be true');
          },
          false: () => {
            if (actual !== false) throw new Error('Assertion failed: expected ' + actual + ' to be false');
          },
        };
        target.have = {
          property: (propName, expectedVal) => {
            if (!actual || typeof actual !== 'object' || !(propName in actual)) {
              throw new Error('Assertion failed: target does not have property ' + propName);
            }
            if (expectedVal !== undefined && actual[propName] !== expectedVal) {
              throw new Error('Assertion failed: property ' + propName + ' expected ' + expectedVal + ' but got ' + actual[propName]);
            }
          },
          status: (expectedCode) => {
            if (!__response || __response.code !== expectedCode) {
              throw new Error('Assertion failed: expected status code ' + expectedCode + ' but got ' + (__response ? __response.code : undefined));
            }
          },
        };
      };
      wrapMatchers(assertions.to, false);
      assertions.to.not = {};
      wrapMatchers(assertions.to.not, true);
      return assertions;
    };
    const __pm = {
      environment: {
        set: (k, v) => { envMap[k] = String(v); },
        get: (k) => envMap[k],
      },
      globals: {
        set: (k, v) => { globalsMap[k] = String(v); },
        get: (k) => globalsMap[k],
      },
      variables: {
        set: (k, v) => { envMap[k] = String(v); },
        get: (k) => envMap[k] || globalsMap[k],
      },
    };
    if (__response) {
      __pm.response = {
        code: __response.code,
        status: __response.code,
        responseTime: __response.responseTime,
        responseSize: __response.responseSize,
        text: () => __response.rawText,
        json: () => __response.data,
        to: {
          have: {
            status: (expectedCode) => {
              if (__response.code !== expectedCode) {
                throw new Error('Expected status ' + expectedCode + ' but got ' + __response.code);
              }
            },
          },
        },
      };
      __pm.test = (title, fn) => {
        try {
          fn();
          tests.push({ title, passed: true });
        } catch (e) {
          tests.push({ title, passed: false, message: e && e.message ? e.message : String(e) });
        }
      };
      __pm.expect = __createExpect;
    }
  `;
}

function executeInFallbackSandbox(
  mode: 'pre' | 'test',
  script: string,
  payload: { env: Record<string, string>; globals: Record<string, string>; response?: TestScriptResponse }
): TestScriptResult {
  const ctx = {
    env: { ...payload.env },
    globals: { ...payload.globals },
    response: payload.response || null,
  };
  const body = `
    "use strict";
    ${buildSandboxPrelude()}
    try {
      const fn = new Function('pm', 'console', 'setTimeout', __script);
      fn(__pm, __console, () => {}, undefined);
    } catch (e) {
      logs.push((__mode === 'test' ? '[Test Script Error] ' : '[Script Error] ') + (e && e.message ? e.message : String(e)));
    }
    return { tests, env: envMap, globals: globalsMap, logs };
  `;
  const runner = new Function('__ctx', '__script', '__mode', body);
  return runner(ctx, script, mode) as TestScriptResult;
}

interface PendingScriptRun {
  resolve: (result: TestScriptResult) => void;
  timer: ReturnType<typeof setTimeout>;
  mode: 'pre' | 'test';
  payload: { env: Record<string, string>; globals: Record<string, string> };
}

let sharedWorker: Worker | null = null;
let sharedWorkerUrl: string | null = null;
let scriptRequestSeq = 0;
const pendingScriptRuns = new Map<number, PendingScriptRun>();

function scriptErrorResult(
  mode: 'pre' | 'test',
  payload: { env: Record<string, string>; globals: Record<string, string> },
  message: string
): TestScriptResult {
  const prefix = mode === 'test' ? '[Test Script Error] ' : '[Script Error] ';
  return {
    tests: [],
    env: { ...payload.env },
    globals: { ...payload.globals },
    logs: [`${prefix}${message}`],
  };
}

function resetScriptWorker(message: string) {
  for (const pending of pendingScriptRuns.values()) {
    clearTimeout(pending.timer);
    pending.resolve(scriptErrorResult(pending.mode, pending.payload, message));
  }
  pendingScriptRuns.clear();
  if (sharedWorker) {
    try { sharedWorker.terminate(); } catch {}
    sharedWorker = null;
  }
  if (sharedWorkerUrl) {
    try { URL.revokeObjectURL(sharedWorkerUrl); } catch {}
    sharedWorkerUrl = null;
  }
}

function getOrCreateScriptWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  const workerSource = `
    self.onmessage = function(ev) {
      const { id, mode, script, ctx } = ev.data;
      const __ctx = ctx;
      ${buildSandboxPrelude()}
      try {
        const fn = new Function('pm', 'console', 'setTimeout', 'window', 'document', 'fetch', 'XMLHttpRequest', script);
        fn(__pm, __console, () => {}, undefined, undefined, undefined, undefined);
      } catch (e) {
        logs.push((mode === 'test' ? '[Test Script Error] ' : '[Script Error] ') + (e && e.message ? e.message : String(e)));
      }
      self.postMessage({ id, result: { tests, env: envMap, globals: globalsMap, logs } });
    };
  `;
  const blob = new Blob([workerSource], { type: 'application/javascript' });
  sharedWorkerUrl = URL.createObjectURL(blob);
  const worker = new Worker(sharedWorkerUrl);
  worker.onmessage = (ev: MessageEvent) => {
    const { id, result } = ev.data || {};
    const pending = pendingScriptRuns.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingScriptRuns.delete(id);
    pending.resolve(result as TestScriptResult);
  };
  worker.onerror = (err: ErrorEvent) => {
    resetScriptWorker(err.message || 'Unknown worker error');
  };
  sharedWorker = worker;
  return worker;
}

/** 脚本 Worker 复用：避免每次请求都创建/销毁 Blob Worker 并重新编译沙箱前导代码。 */
function executeInWorker(
  mode: 'pre' | 'test',
  script: string,
  payload: { env: Record<string, string>; globals: Record<string, string>; response?: TestScriptResponse },
  timeoutMs: number
): Promise<TestScriptResult> {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return Promise.resolve(executeInFallbackSandbox(mode, script, payload));
  }

  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = getOrCreateScriptWorker();
    } catch {
      resolve(executeInFallbackSandbox(mode, script, payload));
      return;
    }
    const id = ++scriptRequestSeq;
    const timer = setTimeout(() => {
      pendingScriptRuns.delete(id);
      resolve(scriptErrorResult(mode, payload, `Script execution timed out (${timeoutMs}ms)`));
      // 超时的脚本可能仍在 Worker 中死循环，销毁并重建以隔离后续请求。
      resetScriptWorker('Script execution timed out');
    }, timeoutMs);
    pendingScriptRuns.set(id, { resolve, timer, mode, payload });
    worker.postMessage({
      id,
      mode,
      script,
      ctx: {
        env: { ...payload.env },
        globals: { ...payload.globals },
        response: payload.response || null,
      },
    });
  });
}

export class ScriptSandbox {
  public static async runPreScript(
    script: string,
    context: ScriptExecutionContext
  ): Promise<PreScriptResult> {
    if (!script || !script.trim()) {
      return {
        env: { ...context.env },
        globals: { ...context.globals },
        logs: [],
      };
    }
    const res = await executeInWorker(
      'pre',
      script,
      { env: context.env, globals: context.globals },
      2000
    );
    return {
      env: res.env,
      globals: res.globals,
      logs: res.logs,
    };
  }

  public static async runTests(
    script: string,
    response: TestScriptResponse,
    context: ScriptExecutionContext
  ): Promise<TestScriptResult> {
    if (!script || !script.trim()) {
      return {
        tests: [],
        env: { ...context.env },
        globals: { ...context.globals },
        logs: [],
      };
    }
    return executeInWorker(
      'test',
      script,
      { env: context.env, globals: context.globals, response },
      3000
    );
  }
}
