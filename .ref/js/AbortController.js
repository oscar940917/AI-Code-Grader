// 使用 AbortController 限制 30 秒超時
const controller = new AbortController();
const timeoutId = setTimeout(() => controller.abort(), 30000); // 30秒強制中斷

try {
  const response = await openai.chat.completions.create({ ...sth }, { signal: controller.signal });
} catch (error) {
  if (error.name === 'AbortError') {
    // 告訴學生：目前批改人數較多，請稍後再試
  }
} finally {
    clearTimeout(timeoutId);
}
