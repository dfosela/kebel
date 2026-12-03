// What agy prints in stream-json mode for a successful answer.
export const agyReply = (response) =>
  `${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response } })}\n`;
