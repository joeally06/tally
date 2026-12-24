// Gives the worker the `AI.run()` it expects from Cloudflare, using an Ollama server.
export function createOllama({url, model = 'llama3.1:8b', fetcher = fetch, timeoutMs = 55_000}) {
  const endpoint = new URL('/api/chat', url);
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('OLLAMA_URL must start with http:// or https://');
  return {
    // The worker names a Cloudflare model; the one configured here is used instead.
    async run(_model, {messages, max_tokens, temperature, response_format}) {
      const res = await fetcher(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          model, messages, stream: false,
          ...(response_format?.json_schema ? {format: response_format.json_schema} : {}),
          options: {num_predict: max_tokens, temperature},
        }),
      });
      if (!res.ok) throw new Error('ollama unavailable');
      return {response: (await res.json()).message?.content};
    },
  };
}
