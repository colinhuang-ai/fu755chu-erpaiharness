// Kết nối văn phòng agent với runner Claude Code (runner/server.ts) qua /office/api.
import { useEffect, useRef, useState } from 'react';
import { KINDS, agentDef } from './data';
import { failReal, finishReal, realProgress, type Office, type Task } from './engine';

const API = `${import.meta.env.BASE_URL}api`;
type Line = { k: string; s: string };
interface RunView { id: string; status: string; lines: Line[]; result?: { costUsd: number; tokens: number }; error?: string }

export interface RunnerHealth { online: boolean; claude?: string | null; running?: number; parallel?: number }

export function useRunnerHealth(): RunnerHealth {
  const [h, setH] = useState<RunnerHealth>({ online: false });
  useEffect(() => {
    let alive = true;
    const ping = () => fetch(`${API}/health`).then(r => (r.ok ? r.json() : Promise.reject())).then(
      (j: RunnerHealth & { ok: boolean }) => { if (alive) setH({ online: !!j.ok, claude: j.claude, running: j.running, parallel: j.parallel }); },
      () => { if (alive) setH({ online: false }); },
    );
    ping();
    const id = setInterval(ping, 4000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return h;
}

/** Gửi việc “chạy thật” lên runner khi agent ngồi vào bàn, theo dõi nhật ký đến khi xong */
export function useRunnerBridge(o: Office, act: (fn: (o: Office) => void) => void, online: boolean) {
  const streams = useRef(new Map<string, EventSource>());
  const starting = useRef(new Set<string>());

  useEffect(() => {
    if (!online) return;
    for (const t of o.tasks) {
      if (!t.real || t.status !== 'doing' || !t.assignee) continue;
      const ag = o.agents[t.assignee];
      if (!t.runId) {
        if (ag.mode !== 'work' || ag.taskId !== t.id || starting.current.has(t.id)) continue;
        starting.current.add(t.id);
        startRun(o, t).then(
          run => { act(x => { const y = x.tasks.find(z => z.id === t.id); if (y) y.runId = run.id; }); },
          (e: Error) => act(x => failReal(x, t.id, `Không gửi được việc cho runner: ${e.message}`)),
        ).finally(() => starting.current.delete(t.id));
      } else if (!streams.current.has(t.runId)) {
        follow(t.id, t.runId);
      }
    }
  });

  useEffect(() => () => { for (const es of streams.current.values()) es.close(); }, []);

  function follow(taskId: string, runId: string) {
    const es = new EventSource(`${API}/runs/${runId}/events`);
    streams.current.set(runId, es);
    let lines: Line[] = [];
    const end = (status: string, result?: RunView['result'], error?: string) => {
      es.close();
      streams.current.delete(runId);
      act(x => {
        if (status === 'done' && result) finishReal(x, taskId, result, lines);
        else failReal(x, taskId, error ?? `Phiên kết thúc: ${status}`, lines);
      });
    };
    es.onmessage = ev => {
      const m = JSON.parse(ev.data) as { type: string; run?: RunView; line?: Line; status?: string; result?: RunView['result']; error?: string };
      if (m.type === 'snapshot' && m.run) {
        lines = m.run.lines;
        if (['done', 'error', 'stopped'].includes(m.run.status)) return end(m.run.status, m.run.result, m.run.error);
        act(x => realProgress(x, taskId, lines));
      } else if (m.type === 'line' && m.line) {
        lines = [...lines, m.line];
        act(x => realProgress(x, taskId, lines));
      } else if (m.type === 'end') {
        end(m.status ?? 'error', m.result, m.error);
      }
    };
    es.onerror = () => {
      // Runner tắt hoặc mất phiên: hỏi trạng thái một lần, không có thì báo lỗi
      if (es.readyState !== EventSource.CLOSED) return;
      streams.current.delete(runId);
      fetch(`${API}/runs/${runId}`).then(r => (r.ok ? r.json() : Promise.reject(new Error('runner không còn phiên này')))).then(
        (run: RunView) => { if (['done', 'error', 'stopped'].includes(run.status)) { lines = run.lines; end(run.status, run.result, run.error); } },
        (e: Error) => act(x => failReal(x, taskId, e.message, lines)),
      );
    };
  }
}

async function startRun(o: Office, t: Task): Promise<RunView> {
  const a = agentDef(t.assignee)!;
  const c = o.config[a.id];
  const res = await fetch(`${API}/runs`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      agentId: a.id, agentName: a.name, agentTitle: a.title,
      config: { model: c.model, effort: c.effort, permission: c.permission, budgetUsd: c.budgetUsd, tools: c.tools, prompt: c.prompt },
      task: { id: t.id, kind: t.kind, kindLabel: KINDS[t.kind].label, title: t.title, ref: t.ref, customer: t.customer, amount: t.amount, liters: t.liters, detail: t.detail, feedback: t.feedback },
    }),
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
  return res.json();
}

export async function stopRun(runId: string) {
  await fetch(`${API}/runs/${runId}/stop`, { method: 'POST' }).catch(() => undefined);
}

export interface Proposal { id: string; at: string; agent: string; tool: string; summary: string; doc?: string; details?: unknown }
/** Các đề xuất (thao tác ghi) mà agent gửi qua MCP trong một phiên – chưa có hiệu lực */
export function useProposals(runId?: string) {
  const [rows, setRows] = useState<Proposal[] | null>(null);
  useEffect(() => {
    if (!runId) return;
    let alive = true;
    fetch(`${API}/proposals?run=${encodeURIComponent(runId)}`).then(r => (r.ok ? r.json() : [])).then((x: Proposal[]) => { if (alive) setRows(x); }, () => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [runId]);
  return rows;
}
