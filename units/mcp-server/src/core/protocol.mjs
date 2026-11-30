// protocol.mjs — 原生 JSON-RPC 2.0 与 MCP 协议常量与编解码器

export const JSONRPC_VERSION = '2.0';
export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const ErrorCodes = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
};

export function createResponse(id, result) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    result,
  };
}

export function createError(id, code, message, data = undefined) {
  const err = { code, message };
  if (data !== undefined) {
    err.data = data;
  }
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    error: err,
  };
}

export function createNotification(method, params = undefined) {
  const notif = {
    jsonrpc: JSONRPC_VERSION,
    method,
  };
  if (params !== undefined) {
    notif.params = params;
  }
  return notif;
}
