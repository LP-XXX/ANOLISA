import { describe, it, expect } from "vitest";
import { Assembler } from "../src/assembler.js";
import { estimateTokens } from "../src/estimate-tokens.js";
import type { AgentMessage } from "../src/openclaw-bridge.js";

function makeTurns(turnCount: number): AgentMessage[] {
  const msgs: AgentMessage[] = [];
  for (let t = 0; t < turnCount; t++) {
    msgs.push({ role: "user", content: `Turn ${t + 1} question about topic ${t + 1}` });
    msgs.push({ role: "assistant", content: `Turn ${t + 1} answer about topic ${t + 1}` });
  }
  return msgs;
}

describe("Assembler", () => {
  const assembler = new Assembler(3);

  it("returns empty messages for empty conversation", () => {
    const result = assembler.assemble({
      messages: [],
      summaries: new Map(),
      tokenBudget: 10000,
      freshTailTurns: 3,
    });
    expect(result.messages).toHaveLength(0);
    expect(result.estimatedTokens).toBe(0);
  });

  it("returns all messages when turns <= freshTailTurns", () => {
    const msgs = makeTurns(3);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map(),
      tokenBudget: 100000,
      freshTailTurns: 3,
    });
    expect(result.messages).toHaveLength(6);
    expect(result.stats.totalTurns).toBe(3);
  });

  it("trims to fresh tail when turns > freshTailTurns", () => {
    const msgs = makeTurns(6);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map(),
      tokenBudget: 100000,
      freshTailTurns: 3,
    });
    expect(result.stats.freshTailTurnCount).toBe(3);
    expect(result.stats.freshTailMessageCount).toBe(6);
    expect(result.stats.totalTurns).toBe(6);
  });

  it("inserts summary message when summaries exist", () => {
    const msgs = makeTurns(5);
    const summaries = new Map<number, string>([
      [1, "Discussed topic 1"],
      [2, "Discussed topic 2"],
    ]);

    const result = assembler.assemble({
      messages: msgs,
      summaries,
      tokenBudget: 100000,
      freshTailTurns: 3,
    });

    const summaryMsg = result.messages[0];
    expect(summaryMsg.role).toBe("user");
    expect(summaryMsg.content).toContain("[summary]");
    expect(summaryMsg.content).toContain("Turn 1: Discussed topic 1");
    expect(summaryMsg.content).toContain("Turn 2: Discussed topic 2");
    expect(result.stats.summaryCount).toBe(2);
  });

  it("does not include summary for recent turns in summary block", () => {
    const msgs = makeTurns(4);
    const summaries = new Map<number, string>([
      [1, "Old topic"],
      [4, "Recent topic"],
    ]);

    const result = assembler.assemble({
      messages: msgs,
      summaries,
      tokenBudget: 100000,
      freshTailTurns: 3,
    });

    const summaryMsg = result.messages[0];
    expect(summaryMsg.content).toContain("Turn 1: Old topic");
    expect(summaryMsg.content).not.toContain("Recent topic");
  });

  it("includes the inserted summary message in its token estimate", () => {
    const msgs = makeTurns(4);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map([[1, "Detailed summary ".repeat(200)]]),
      tokenBudget: 10000,
      freshTailTurns: 3,
    });

    const summaryTokens = estimateTokens(JSON.stringify(result.messages[0]));
    expect(summaryTokens).toBeGreaterThan(500);
    expect(result.estimatedTokens).toBeGreaterThan(summaryTokens);
    for (let index = 0; index < msgs.length - 2; index++) {
      expect(result.messages[index + 1]).toBe(msgs[index + 2]);
    }
  });

  it("counts fallback previews as part of the returned context", () => {
    const msgs = makeTurns(5);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map(),
      tokenBudget: 100000,
      freshTailTurns: 3,
    });

    const tailTokens = msgs.slice(4).reduce(
      (total, message) => total + estimateTokens(JSON.stringify(message)),
      0,
    );
    expect(result.estimatedTokens).toBe(
      tailTokens + estimateTokens(JSON.stringify(result.messages[0])),
    );
  });

  it("shows [no summary] for older turns without summaries", () => {
    const msgs = makeTurns(5);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map(),
      tokenBudget: 100000,
      freshTailTurns: 3,
    });

    const hasFallback = result.messages.some((m) =>
      typeof m.content === "string" && m.content.includes("[no summary]")
    );
    expect(hasFallback).toBe(true);
    expect(result.stats.droppedTurns).toBe(2);
  });

  it("fresh tail messages preserve original order", () => {
    const msgs = makeTurns(5);
    const result = assembler.assemble({
      messages: msgs,
      summaries: new Map(),
      tokenBudget: 100000,
      freshTailTurns: 3,
    });

    const tailMsgs = result.messages.filter(
      (m) => typeof m.content !== "string" || !m.content.includes("[summary]")
    );
    expect(tailMsgs[0].content).toContain("Turn 3");
    expect(tailMsgs[tailMsgs.length - 1].content).toContain("Turn 5");
  });

  it("uses tool output in fallback previews within the summary budget", () => {
    const messages: AgentMessage[] = [
      { role: "toolResult", content: [{ type: "tool_result", output: "exit 17" }] },
      { role: "user", content: "next" },
    ];
    const input = { messages, summaries: new Map(), tokenBudget: 100000, freshTailTurns: 1 };
    const fallback = assembler.assemble(input);
    expect(fallback.messages[0].content).toContain("Turn 1: [no summary] exit 17");
    expect(fallback.messages[1]).toBe(messages[1]);

    const summary = assembler.assemble({ ...input, summaries: new Map([[1, "Known summary"]]) });
    expect(summary.messages[0].content).toContain("Turn 1: Known summary");
    expect(summary.messages[0].content).not.toContain("exit 17");

    const tighter = assembler.assemble({ ...input, tokenBudget: fallback.estimatedTokens - 1 });
    expect(tighter.messages.map((message) => message.content).join(" ")).not.toContain("exit 17");
    expect(tighter.messages.at(-1)).toBe(messages[1]);
  });

  it("previews mixed text and string tool output without serializing other blocks", () => {
    const messages: AgentMessage[] = [
      {
        role: "toolResult",
        content: [
          { type: "text", text: "result" },
          { type: "tool_result", output: "x".repeat(70) + " beyond the preview" },
          { type: "tool_result", output: { private: "structured" } },
          { type: "image", text: "image marker" },
        ],
      },
      { role: "user", content: "next" },
    ];
    const result = assembler.assemble({
      messages, summaries: new Map(), tokenBudget: 100000, freshTailTurns: 1,
    });
    expect(result.messages[0].content).toContain(`result ${"x".repeat(53)}...`);
    expect(result.messages[0].content).not.toMatch(/beyond the preview|structured|image marker/);
  });

  it.each(["assistant", "toolResult"])("gives a leading %s its own summary turn", (role) => {
    const messages: AgentMessage[] = [
      { role, content: "leading context" },
      { role: "user", content: "new question" },
      { role: "assistant", content: "new answer" },
      { role: "user", content: "latest question" },
    ];
    const result = assembler.assemble({
      messages,
      summaries: new Map([[1, "Leading turn summary"], [2, "New question summary"]]),
      tokenBudget: 100000,
      freshTailTurns: 1,
    });
    expect(result.messages[0].content).toContain("Turn 1: Leading turn summary");
    expect(result.messages[0].content).toContain("Turn 2: New question summary");
    expect(result.messages.slice(1)).toEqual(messages.slice(3));
  });
});
