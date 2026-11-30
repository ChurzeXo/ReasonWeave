// elicitation-helper.mjs — MCP Elicitation 交互授权校验与闭环辅助函数

/**
 * 核验工具调用是否已通过 Elicitation 确认，未通过则生成交互请求卡片
 * @param {import('./server.mjs').McpServer | undefined} server
 * @param {object} args
 * @param {object} spec
 * @returns {{ authorized: boolean, data?: object, response?: object }}
 */
export function verifyOrRequestElicitation(server, args, spec) {
  // 1. 显式确认通道
  if (args.confirmed === true) {
    return { authorized: true, data: args };
  }

  // 2. 通过 elicitation_id 核验客户端响应状态
  if (args.elicitation_id && server) {
    const item = server.getElicitation(args.elicitation_id);
    if (!item) {
      return {
        authorized: false,
        response: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  status: 'ELICITATION_NOT_FOUND',
                  elicitationId: args.elicitation_id,
                  message: `未找到对应的 Elicitation 会话: ${args.elicitation_id}`,
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        },
      };
    }

    if (item.status === 'confirmed') {
      return {
        authorized: true,
        data: { ...(item.response || {}), ...args },
      };
    }

    if (item.status === 'rejected' || item.status === 'cancelled') {
      return {
        authorized: false,
        response: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  status: 'ELICITATION_REJECTED',
                  elicitationId: args.elicitation_id,
                  message: `人类已在 Elicitation 交互中取消或拒绝该操作 (status=${item.status})。`,
                },
                null,
                2
              ),
            },
          ],
          isError: false,
        },
      };
    }

    return {
      authorized: false,
      response: {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                status: 'ELICITATION_PENDING',
                elicitationId: args.elicitation_id,
                message: `Elicitation [${args.elicitation_id}] 仍在等待人类确认。`,
              },
              null,
              2
            ),
          },
        ],
        isError: false,
      },
    };
  }

  // 3. 尚未确认，发起新的 Elicitation
  const elicitId = server
    ? server.createElicitation(spec.title, spec.message, spec.formSchema)
    : null;

  return {
    authorized: false,
    response: {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              status: 'ELICITATION_REQUIRED',
              elicitationId: elicitId,
              title: spec.title,
              formSchema: spec.formSchema,
              message: spec.requiredMessage,
            },
            null,
            2
          ),
        },
      ],
      isError: false,
    },
  };
}
