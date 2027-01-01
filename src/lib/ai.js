'use strict';
/**
 * Gọi Claude, trả lời theo đúng một khuôn JSON. Bật khi có biến môi trường MTGECO_AI_KEY=sk-ant-...
 * Không có khóa, lỗi mạng, quá hạn mức hoặc AI từ chối: trả null, nơi gọi tự xử lý bằng quy tắc từ khóa.
 */
const MODEL = 'claude-opus-5-6';
const key = () => String(process.env.MTGECO_AI_KEY || '').trim();

/** Che số điện thoại và email: AI không cần liên hệ của khách để phân loại */
const mask = (text) => String(text || '').replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]').replace(/\+?\d[\d .-]{7,}\d/g, '[số]');

async function ask(system, text, schema) {
  if (!key()) return null;
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json', 'x-api-key': key(), 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 4000, output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        system, messages: [{ role: 'user', content: mask(text) }],
      }),
    });
    const data = await res.json();
    if (!res.ok || data.stop_reason !== 'end_turn') throw new Error(`${res.status} ${data.error?.type || data.stop_reason}`);
    return JSON.parse(data.content.find((b) => b.type === 'text').text);
  } catch (e) {
    console.error('AI không trả lời, dùng quy tắc từ khóa:', e.message);
    return null;
  }
}

module.exports = { ask, mask };
