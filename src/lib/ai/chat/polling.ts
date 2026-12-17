// src/lib/ai/chat/polling.ts

import { getRunState, submitToolOutputs } from "@/lib/backboard";
import {
  addGearToTrip,
  createTrip,
  getUserGear,
  getUserProfile,
  getWeatherForecast,
  updateUserPreferences,
} from "@/lib/ai/tools";
import type { BackboardRun, BackboardToolCall } from "./types";

async function executeToolCall(
  call: BackboardToolCall,
  userId: string,
  turnToken?: string,
): Promise<string> {
  let args = call.function.arguments;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {}
  }



  try {
    switch (call.function.name) {
      case "create_trip":
        return JSON.stringify(
          await createTrip(
            userId,
            args as unknown as Parameters<typeof createTrip>[1],
          ),
        );
      case "get_user_gear": {
        const res = await getUserGear(userId);
        if (!res || (Array.isArray(res) && res.length === 0)) {
          return JSON.stringify({ message: "User has no gear in closet." });
        }
        return JSON.stringify(res);
      }
      case "get_user_profile":
        return JSON.stringify(await getUserProfile(userId, turnToken));
      case "update_user_preferences":
        return JSON.stringify(
          await updateUserPreferences(
            userId,
            args as Parameters<typeof updateUserPreferences>[1],
            turnToken,
          ),
        );
      case "add_gear_to_trip":
        return JSON.stringify(
          await addGearToTrip(
            userId,
            args as unknown as Parameters<typeof addGearToTrip>[1],
          ),
        );
      case "get_weather_forecast":
        return JSON.stringify(
          await getWeatherForecast(
            args as Parameters<typeof getWeatherForecast>[0],
          ),
        );
      default:
        return JSON.stringify({ error: "Unknown tool" });
    }
  } catch {
    console.error(JSON.stringify({ event: "ai_tool_execution_failed" }));
    return JSON.stringify({ error: "Could not complete this tool request." });
  }
}

export const AI_POLL_TIMEOUT_MS = 35_000;
const MAX_STEPS = 60;
const MAX_TOOL_CALLS = 40;

export async function pollRun(
  threadId: string,
  initialRun: BackboardRun,
  userId: string,
  beforeTool?: () => Promise<void>,
  turnToken?: string,
): Promise<BackboardRun> {
  let run = initialRun;
  const outputs = new Map<string, { fingerprint: string; output: string }>();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_POLL_TIMEOUT_MS);
  const requireTime = () => {
    if (controller.signal.aborted) throw new Error("PackBot response timed out");
  };
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      requireTime();
      const status = run.status?.toLowerCase();
      if (status === "completed") return run;
      if (["failed", "cancelled", "expired", "incomplete"].includes(status ?? "")) {
        throw new Error("PackBot could not complete this response");
      }
      if (status === "requires_action") {
        const runId = run.run_id ?? initialRun.run_id;
        if (!runId) throw new Error("PackBot tool request is missing its run");
        const calls = run.tool_calls ?? run.required_action?.submit_tool_outputs?.tool_calls;
        if (!calls?.length || calls.length > MAX_TOOL_CALLS) throw new Error("Invalid PackBot tool request");
        // Cache by provider call ID before resubmitting. Replayed requests must never
        // create the same trip or mutate gear twice in this turn.
        const toolOutputs = new Map<string, { tool_call_id: string; output: string }>();
        for (const call of calls) {
          requireTime();
          if (!call.id || !call.function?.name) throw new Error("Invalid PackBot tool request");
          const fingerprint = JSON.stringify(call.function);
          const cached = outputs.get(call.id);
          if (cached && cached.fingerprint !== fingerprint) throw new Error("PackBot reused a tool identity");
          if (!cached && outputs.size >= MAX_TOOL_CALLS) throw new Error("PackBot tool limit reached");
          if (!cached) await beforeTool?.();
          requireTime();
          const output = cached?.output ?? await executeToolCall(call, userId, turnToken);
          outputs.set(call.id, { fingerprint, output });
          toolOutputs.set(call.id, { tool_call_id: call.id, output });
        }
        await beforeTool?.();
        requireTime();
        const next = await submitToolOutputs(threadId, runId, [...toolOutputs.values()], controller.signal);
        run = { ...next, run_id: next.run_id ?? run.run_id ?? initialRun.run_id };
      } else if (status === "queued" || status === "in_progress") {
        await new Promise(resolve => setTimeout(resolve, 500));
        requireTime();
        await beforeTool?.();
        requireTime();
        const next = await getRunState(threadId, run, controller.signal);
        if (next) run = { ...next, run_id: next.run_id ?? run.run_id };
      } else {
        throw new Error("PackBot returned an unknown response status");
      }
    }
    throw new Error("PackBot response exceeded its step limit");
  } finally {
    clearTimeout(timer);
  }
}
