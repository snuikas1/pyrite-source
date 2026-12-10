#!/usr/bin/env node
// A stand-in for the `claude` CLI, for tests only: it speaks the stream-json protocol the bridge expects (the
// initialize handshake, the init event, a permission request per lookup, the answer streamed as StructuredOutput
// pieces, the rate-limit event and the result) and never calls any model. Nothing in Pyrite ships it.
//   claude --version | claude auth status --json | claude -p … (as the bridge runs it)
// The bridge gives its child a stripped environment, so the fake reads its files from its working directory (the
// bridge config's cwd): fake-scenario.json and fake-log.jsonl there (or FAKE_CLAUDE_SCENARIO / FAKE_CLAUDE_LOG).
// The scenario file: { "scenarios": [{ "match": "<regex on the first input>", "turns": [turn, …] }] }
//   (the first scenario whose match fits the first user message is used; no match: the last one). Each user message
//   takes the next turn: { "lookups": [{ "tool": "WebSearch", "input": {…} }], "answer": {…}, "error": { "result",
//   "subtype", "api_error_status" }, "assistantError": "rate_limit", "rateLimit": { "status": … }, "exit": <code>,
//   "stderr": "…", "hang": true, "delayMs": <ms before the result>, "resultAt": <the wall-clock ms (Date.now) the
//   result is held to, after delayMs>, "ms": <the result's duration_ms> }.
// 0.3.18: a lookup may carry "results": [{ "title", "url" }]: once the bridge allows that search, the fake prints its
//   tool_result as Claude Code does (a user event: the text's "Links: [...]" line and the event's tool_use_result, both
//   naming them); with "resultsIn": "text" or "event" only that one does. The first user message is matched by its first
//   text block (a name check's message opens with the picture), and each permission request carries its tool_use_id.
//   A page read may carry "read": { "code": 200 | 404 | … } or { "redirect": "<url>" } or { "error": "<text>" }: once
//   the bridge allows it, the fake prints its tool_result as Claude Code 2.1.312 does (readResult).
// The log gets one JSON line per event the fake saw or did (its args, each stdin line, each lookup's answer, its pid).
import { appendFileSync, closeSync, existsSync, openSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const logFile = process.env.FAKE_CLAUDE_LOG ?? join(process.cwd(), 'fake-log.jsonl');
const log = (what) => {
  if (logFile) appendFileSync(logFile, `${JSON.stringify({ pid: process.pid, ...what })}\n`);
};

if (args[0] === '--version') {
  console.log('2.1.300 (Claude Code)');
  process.exit(0);
}
if (args[0] === 'auth' && args[1] === 'status') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max', email: 'fake@example.invalid' }));
  process.exit(0);
}
if (args[0] !== '-p') process.exit(2);

// 0.3.11: and the page-read deadline the bridge gave it (CLAUDE_CODE_WEBFETCH_DEADLINE_MS), null when none. 0.3.13:
// and when it started, for the bridge's stagger
log({ event: 'start', args, webfetchDeadline: process.env.CLAUDE_CODE_WEBFETCH_DEADLINE_MS ?? null, at: Date.now() });
const model = args[args.indexOf('--model') + 1];
const scenarioFile = process.env.FAKE_CLAUDE_SCENARIO ?? join(process.cwd(), 'fake-scenario.json');
const scenarios = existsSync(scenarioFile) ? JSON.parse(readFileSync(scenarioFile, 'utf8')).scenarios : [];
const out = (ev) => process.stdout.write(`${JSON.stringify(ev)}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let scenario = null;
let turn = 0;
let reqN = 0;
const waiting = new Map();
let busy = Promise.resolve();

// A scenario with `runs` (a list of turn lists) gives each new process the next list, counted in files beside the
// scenario, so successive checks can answer differently (the exam self-test's flip-flop). 0.3.14: each process claims
// its number by creating fake-run-<scenario>-<n> (create fails when the file is there), so two children fed at once
// (a vote's two checks on two warm spares) never take the same one; the log says which it took.
function pickScenario(text) {
  const at = scenarios.findIndex((s) => s.match === undefined || new RegExp(s.match).test(text));
  const s = scenarios[at] ?? scenarios.at(-1) ?? { turns: [{ answer: null }] };
  if (!Array.isArray(s.runs)) return s;
  let n = 0;
  for (; ; n++) {
    try {
      closeSync(openSync(join(dirname(scenarioFile), `fake-run-${at}-${n}`), 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  log({ event: 'run', n });
  return { turns: s.runs[n % s.runs.length] };
}

async function ask(tool, input, toolUseId) {
  const id = `fake-${++reqN}`;
  const answer = new Promise((resolve) => waiting.set(id, resolve));
  out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: toolUseId } });
  return answer;
}

// a search's result as Claude Code prints it (0.3.18): the tool_result's text names the addresses on its Links line, and
// the event's tool_use_result names them again
function searchResult(toolUseId, query, results, only) {
  const head = `Web search results for query: "${query}"`;
  out({
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: only === 'event' ? head : `${head}\n\nLinks: ${JSON.stringify(results)}` }] },
    ...(only === 'text' ? {} : { tool_use_result: { query, results: [{ tool_use_id: `srvtoolu_${toolUseId}`, content: results }], durationSeconds: 1 } }),
  });
}

// a page read's result as Claude Code 2.1.312 prints it (0.3.18, seen on the real one): a page that came back gives its
// summary and code 200; another code its "The server returned HTTP …" text, a redirect its "REDIRECT DETECTED:" text
// (neither is an error); a page it could not reach at all, is_error and the error as a string tool_use_result
const CODE_TEXT = { 200: 'OK', 307: 'Temporary Redirect', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error' };
function readResult(toolUseId, url, read) {
  if (typeof read.error === 'string') {
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: read.error, is_error: true, tool_use_id: toolUseId }] }, tool_use_result: `Error: ${read.error}` });
    return;
  }
  const code = typeof read.redirect === 'string' ? 307 : read.code;
  const codeText = CODE_TEXT[code] ?? '';
  const result =
    code === 307
      ? `REDIRECT DETECTED: The URL redirects to a location that was not fetched automatically.\n\n    Original URL: ${url}\n    Redirect URL (from the server's Location header — server-supplied, not verified): ${read.redirect}\n    Status: 307 Temporary Redirect`
      : code >= 200 && code < 300
        ? `The page at ${url} shows the picture, first posted on 2021-03-14.`
        : `The server returned HTTP ${code} ${codeText}.\n\nThe response body was not retrieved. If this URL requires authentication, use an authenticated tool (e.g. \`gh\` for GitHub, or an MCP-provided fetch tool) instead of WebFetch.`;
  out({
    type: 'user',
    message: { role: 'user', content: [{ tool_use_id: toolUseId, type: 'tool_result', content: result }] },
    tool_use_result: { bytes: code === 200 ? 4096 : 0, code, codeText, result, durationMs: 900, url },
  });
}

async function runTurn(text) {
  scenario ??= pickScenario(text);
  const t = scenario.turns[Math.min(turn, scenario.turns.length - 1)];
  turn++;
  if (turn === 1) {
    out({ type: 'system', subtype: 'init', tools: ['WebSearch', 'WebFetch', 'StructuredOutput'], mcp_servers: [], apiKeySource: 'none', plugins: [], skills: [], agents: [], model, claude_code_version: '2.1.300' });
  }
  if (t.hang) return;
  for (const l of t.lookups ?? []) {
    const toolUseId = `toolu_fake_${reqN + 1}`;
    const r = await ask(l.tool, l.input, toolUseId);
    if (r?.behavior === 'allow' && Array.isArray(l.results)) searchResult(toolUseId, l.input?.query ?? '', l.results, l.resultsIn);
    if (r?.behavior === 'allow' && l.read) readResult(toolUseId, r.updatedInput?.url ?? l.input?.url, l.read);
    // 0.3.6: and the address the bridge allowed (its updatedInput), to show an http address upgraded; 0.3.14: and
    // the page read's prompt as allowed, to show the bridge's cap on its summary
    log({ event: 'lookup', tool: l.tool, behavior: r?.behavior ?? null, url: r?.updatedInput?.url ?? null, prompt: r?.updatedInput?.prompt ?? null });
  }
  if (t.stderr) process.stderr.write(t.stderr);
  if (t.exit !== undefined) process.exit(t.exit);
  if (t.rateLimit) out({ type: 'rate_limit_event', rate_limit_info: t.rateLimit });
  if (t.assistantError) out({ type: 'assistant', error: t.assistantError, message: { content: [] } });
  if (t.answer) {
    const json = JSON.stringify(t.answer);
    out({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'StructuredOutput' } } });
    for (let i = 0; i < json.length; i += 40) out({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: json.slice(i, i + 40) } } });
    out({ type: 'stream_event', event: { type: 'content_block_stop', index: 1 } });
    await sleep(t.delayMs ?? 0);
    if (t.resultAt !== undefined) await sleep(t.resultAt - Date.now());
    // 0.3.14: when the result went out, to set beside when the bridge's message for it came
    log({ event: 'result', at: Date.now(), ms: t.ms ?? 1000 });
    out({ type: 'result', subtype: 'success', is_error: false, structured_output: t.answer, duration_ms: t.ms ?? 1000, usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: turn > 1 ? 5000 : 0, cache_creation_input_tokens: turn > 1 ? 0 : 5000 } });
  } else if (t.error) {
    out({ type: 'result', subtype: t.error.subtype ?? 'success', is_error: true, result: t.error.result ?? '', ...(t.error.api_error_status === undefined ? {} : { api_error_status: t.error.api_error_status }), duration_ms: 500 });
  } else {
    out({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, duration_ms: 500 });
  }
}

process.stdin.setEncoding('utf8');
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    log({ event: 'stdin', msg });
    if (msg.type === 'control_request' && msg.request?.subtype === 'initialize') {
      out({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { commands: [{ name: 'help', builtin: true }], agents: [], account: { email: 'fake@example.invalid', subscriptionType: 'max' } } } });
    } else if (msg.type === 'control_response') {
      waiting.get(msg.response?.request_id)?.(msg.response?.response);
      waiting.delete(msg.response?.request_id);
    } else if (msg.type === 'user') {
      const text = (Array.isArray(msg.message?.content) ? msg.message.content : []).find((b) => b?.type === 'text')?.text ?? '';
      busy = busy.then(() => runTurn(text));
    }
  }
});
process.stdin.on('end', () => {
  log({ event: 'stdin-end' });
  busy.then(() => process.exit(0));
});
