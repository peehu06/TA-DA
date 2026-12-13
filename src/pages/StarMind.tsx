import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  CircleStop,
  Copy,
  LoaderCircle,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { Link } from "react-router";
import { Markdown } from "../features/starmind/Markdown";
import { GenieMascot } from "../features/starmind/GenieMascot";
import type { LittleGeniePrompt } from "../features/starmind/GenieIntent";
import { useUniverse } from "../stores/universe";
import {
  usePlanner,
  type Goal,
  type Plan,
} from "../features/planner/planner-store";
import "../styles/starmind.css";

type Message = {
  role: "user" | "assistant";
  content: string;
  incomplete?: boolean;
};
type ContextItem = {
  id: string;
  sourceId: string;
  kind: "task" | "goal";
  title: string;
  text: string;
};
type PendingShare = {
  prompt: string;
  preview: ContextItem[];
  retry?: boolean;
};
type FailedRequest = { prompt: string; context: ContextItem[] };
type GenieSettingsSnapshot = {
  configured: boolean;
  enabled: boolean;
};
type StarMindProps = {
  presentation?: "page" | "panel";
  isOpen?: boolean;
  preparedRequest?: LittleGeniePrompt | null;
};
const EMPTY_PLANS: Plan[] = [];
const EMPTY_GOALS: Goal[] = [];
const quickActions = [
  [
    "Plan my day",
    "Help me make a realistic plan for today. Ask me what matters most if needed.",
  ],
  [
    "Explain a study topic",
    "Explain this study topic in clear, simple steps, then give me one example.",
  ],
  [
    "Break down a task",
    "Break this task into clear, manageable next steps. Suggest a small first step.",
  ],
  [
    "Improve my English",
    "Help me improve the English text I share. Point out the main correction and explain it briefly.",
  ],
  [
    "Brainstorm ideas",
    "Help me brainstorm a few practical ideas for the topic I share.",
  ],
  [
    "Create a short quiz",
    "Create a short quiz about the topic I share. Ask one question at a time and wait for my answer.",
  ],
  [
    "Summarize my notes",
    "Summarize the notes I paste into this chat. Keep the key ideas and action points.",
  ],
  [
    "Suggest a learning roadmap",
    "Suggest a beginner-friendly learning roadmap for the topic I share, with a few clear milestones.",
  ],
] as const;

function contextFor(
  tasks: ReturnType<typeof useUniverse.getState>["tasks"],
  taskIds: string[],
  goals: Goal[],
  goalIds: string[],
) {
  const selectedTasks = tasks.filter((task) => taskIds.includes(task.id));
  const selectedGoals = goals.filter((goal) => goalIds.includes(goal.id));
  return [
    ...selectedTasks.map((task) => ({
      id: `task:${task.id}`,
      sourceId: task.id,
      kind: "task" as const,
      title: task.title,
      text: `Task: ${task.title} (priority: ${task.priority}${task.completedAt ? ", completed" : ", open"})`,
    })),
    ...selectedGoals.map((goal) => ({
      id: `goal:${goal.id}`,
      sourceId: goal.id,
      kind: "goal" as const,
      title: goal.title,
      text: `Study or plan goal: ${goal.title} (${goal.metric}, target ${goal.target} ${goal.unit}, current progress ${goal.value} ${goal.unit})`,
    })),
  ];
}

export function StarMind({
  presentation = "page",
  isOpen = true,
  preparedRequest = null,
}: StarMindProps = {}) {
  const tasks = useUniverse((state) => state.tasks);
  const loadTasks = useUniverse((state) => state.load);
  const plans = usePlanner((state) => state.data?.plans ?? EMPTY_PLANS);
  const planDetail = usePlanner((state) => state.data?.detail);
  const refreshPlans = usePlanner((state) => state.refresh);
  const selectPlan = usePlanner((state) => state.select);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [taskIds, setTaskIds] = useState<string[]>([]);
  const [goalIds, setGoalIds] = useState<string[]>([]);
  const [planId, setPlanId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingShare, setPendingShare] = useState<PendingShare | null>(null);
  const [provider, setProvider] = useState<GenieSettingsSnapshot | null>(null);
  const [checkingProvider, setCheckingProvider] = useState(true);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [lastFailed, setLastFailed] = useState<FailedRequest | null>(null);
  const [copiedMessage, setCopiedMessage] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [showLatest, setShowLatest] = useState(false);
  const [contextExpanded, setContextExpanded] = useState(
    presentation === "page",
  );
  const endRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const shouldFollowRef = useRef(true);
  const requestAbort = useRef<AbortController | null>(null);
  const canSend = Boolean(provider?.configured && provider.enabled && online);
  const unavailableMessage = !online
    ? "Little Genie needs an internet connection. Your other TA-DA features remain available."
    : providerError
      ? providerError
      : checkingProvider
        ? "Checking whether Little Genie is available…"
        : !provider?.configured
          ? "Little Genie is not configured yet. Add an eligible Gemini Free-tier key in Settings to enable AI."
          : !provider.enabled
            ? "Little Genie is paused in Settings. You can still prepare prompts; no AI request will be sent."
            : "Little Genie is ready for a user-triggered request.";
  const availableTasks = useMemo(
    () => tasks.filter((task) => !task.completedAt).slice(0, 30),
    [tasks],
  );
  const availableGoals =
    planId && planDetail?.id === planId ? planDetail.goals : EMPTY_GOALS;

  useEffect(() => {
    void loadTasks();
    void refreshPlans();
  }, [loadTasks, refreshPlans]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/starmind/config", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          const value: unknown = await response.json().catch(() => null);
          const message =
            value &&
            typeof value === "object" &&
            "message" in value &&
            typeof value.message === "string"
              ? value.message
              : "Little Genie setup is unavailable. Reconnect the shared workspace and try again.";
          throw new Error(message);
        }
        const value = (await response.json()) as GenieSettingsSnapshot;
        if (!controller.signal.aborted) setProvider(value);
      } catch {
        if (!controller.signal.aborted)
          setProviderError(
            "Little Genie setup could not be checked. Reconnect the shared workspace and try again.",
          );
      } finally {
        if (!controller.signal.aborted) setCheckingProvider(false);
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const syncOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  useEffect(() => () => requestAbort.current?.abort(), []);

  useEffect(() => {
    if (!preparedRequest) return;
    setMessages([]);
    setDraft(preparedRequest.prompt);
    setTaskIds(
      preparedRequest.context?.kind === "task"
        ? [preparedRequest.context.id]
        : [],
    );
    setGoalIds([]);
    setPlanId("");
    setPendingShare(null);
    setError(null);
    setLastFailed(null);
    setContextExpanded(preparedRequest.context?.kind === "task");
    setAnnouncement(
      "A fresh chat is open and earlier in-memory messages were cleared. The draft is editable. Review any selected task details before sharing.",
    );
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [preparedRequest?.id]);

  useEffect(() => {
    if (!isOpen) requestAbort.current?.abort();
  }, [isOpen]);

  useEffect(() => {
    if (shouldFollowRef.current) {
      endRef.current?.scrollIntoView?.({
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
          .matches
          ? "auto"
          : "smooth",
        block: "end",
      });
      setShowLatest(false);
    } else {
      setShowLatest(true);
    }
  }, [messages, busy]);

  function handleMessagesScroll() {
    const element = messagesRef.current;
    if (!element) return;
    const atLatest =
      element.scrollHeight - element.scrollTop - element.clientHeight < 96;
    shouldFollowRef.current = atLatest;
    setShowLatest(!atLatest);
  }

  function toggle(
    items: string[],
    id: string,
    setItems: (next: string[]) => void,
  ) {
    setItems(
      items.includes(id) ? items.filter((item) => item !== id) : [...items, id],
    );
  }

  async function submit(prompt: string) {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    if (!canSend) {
      setError(unavailableMessage);
      return;
    }
    const missingContext = [
      ...taskIds.filter((id) => !tasks.some((task) => task.id === id)),
      ...goalIds.filter((id) => !availableGoals.some((goal) => goal.id === id)),
    ];
    if (missingContext.length) {
      setError(
        "Some selected details are no longer available. Remove them or choose current details before sending.",
      );
      return;
    }
    const context = contextFor(tasks, taskIds, availableGoals, goalIds);
    if (context.length) {
      setPendingShare({ prompt: trimmed, preview: context });
      return;
    }
    await send(trimmed, [], false);
  }

  async function send(
    prompt: string,
    approvedContext: ContextItem[],
    reuseExistingUserMessage: boolean,
  ) {
    if (!prompt.trim() || busy) return;
    if (!canSend) {
      setError(unavailableMessage);
      return;
    }
    const lastUser = [...messages]
      .reverse()
      .find((message) => message.role === "user");
    const reuse =
      reuseExistingUserMessage && lastUser?.content === prompt.trim();
    const next = reuse
      ? [...messages]
      : [...messages, { role: "user" as const, content: prompt.trim() }].slice(
          -16,
        );
    const requestMessages = next
      .filter((message) => !message.incomplete)
      .slice(-16)
      .map(({ role, content }) => ({ role, content }));
    if (approvedContext.length && requestMessages.length) {
      const last = requestMessages[requestMessages.length - 1];
      requestMessages[requestMessages.length - 1] = {
        ...last,
        content: `${last.content}\n\nSelected application context, approved for this request:\n${approvedContext.map((item) => `- ${item.text}`).join("\n")}`,
      };
    }
    shouldFollowRef.current = true;
    setMessages(next);
    setPendingShare(null);
    setError(null);
    setAnnouncement("");
    setBusy(true);
    const controller = new AbortController();
    requestAbort.current = controller;
    let streamedContent = "";
    let lastPartialUpdateAt = 0;
    let retryAllowed = true;
    try {
      const response = await fetch("/api/starmind", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: requestMessages }),
        signal: controller.signal,
      });
      if (!response.ok) {
        retryAllowed = ![400, 401, 403, 404, 429].includes(response.status);
        const result: unknown = await response.json().catch(() => null);
        const message =
          result &&
          typeof result === "object" &&
          "message" in result &&
          typeof result.message === "string"
            ? result.message
            : "Little Genie could not finish that request. Please try again.";
        throw new Error(message);
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const result: unknown = await response.json().catch(() => null);
        if (
          !result ||
          typeof result !== "object" ||
          !("content" in result) ||
          typeof result.content !== "string"
        )
          throw new Error(
            "Little Genie returned an unreadable response. Please try again.",
          );
        const assistant: Message = {
          role: "assistant",
          content: result.content,
        };
        setMessages([...next, assistant].slice(-16));
        setAnnouncement("Little Genie response complete.");
      } else {
        const reader = response.body?.getReader();
        if (!reader)
          throw new Error(
            "Little Genie returned an unreadable response. Please try again.",
          );
        const decoder = new TextDecoder();
        let buffer = "";
        let receivedDone = false;
        let finished = false;
        while (!finished) {
          const { value, done } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          let boundary = buffer.indexOf("\n\n");
          while (boundary >= 0) {
            const event = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const data = event
              .split("\n")
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).trimStart())
              .join("\n");
            if (data) {
              const frame: unknown = JSON.parse(data);
              if (
                frame &&
                typeof frame === "object" &&
                "error" in frame &&
                typeof frame.error === "string"
              )
                throw new Error(frame.error);
              if (
                frame &&
                typeof frame === "object" &&
                "delta" in frame &&
                typeof frame.delta === "string"
              ) {
                streamedContent += frame.delta;
                const now = Date.now();
                if (now - lastPartialUpdateAt >= 80) {
                  lastPartialUpdateAt = now;
                  const partial: Message = {
                    role: "assistant",
                    content: streamedContent,
                    incomplete: true,
                  };
                  setMessages([...next, partial].slice(-16));
                }
              }
              if (
                frame &&
                typeof frame === "object" &&
                "done" in frame &&
                frame.done === true
              ) {
                finished = true;
                receivedDone = true;
              }
            }
            boundary = buffer.indexOf("\n\n");
          }
          if (done) break;
        }
        await reader.cancel().catch(() => undefined);
        if (controller.signal.aborted)
          throw new DOMException("Aborted", "AbortError");
        if (!receivedDone)
          throw new Error(
            "The response ended before it was complete. Review the partial answer and choose Retry if you want to send it again.",
          );
        if (!streamedContent.trim())
          throw new Error(
            "Little Genie returned an empty response. Please try again.",
          );
        const completeMessage: Message = {
          role: "assistant",
          content: streamedContent,
        };
        setMessages([...next, completeMessage].slice(-16));
        setAnnouncement("Little Genie response complete.");
      }
      setDraft("");
      setLastFailed(null);
    } catch (reason) {
      const wasCancelled = controller.signal.aborted;
      if (!controller.signal.aborted) controller.abort();
      if (wasCancelled) {
        setError(
          streamedContent
            ? "Response stopped before it finished. The partial answer is marked incomplete."
            : "Response stopped before it finished. You can retry it if you choose.",
        );
      } else {
        setError(
          reason instanceof TypeError
            ? "Could not reach Little Genie. Check your connection and Gemini project availability; TA-DA will not retry automatically."
            : reason instanceof Error
              ? reason.message
              : "Could not reach Little Genie. Check your connection and try again.",
        );
      }
      setDraft(prompt.trim());
      setLastFailed(
        retryAllowed
          ? { prompt: prompt.trim(), context: approvedContext }
          : null,
      );
      const incompleteMessage: Message = {
        role: "assistant",
        content: streamedContent,
        incomplete: true,
      };
      setMessages(
        streamedContent ? [...next, incompleteMessage].slice(-16) : next,
      );
    } finally {
      if (requestAbort.current === controller) requestAbort.current = null;
      setBusy(false);
    }
  }

  function newChat() {
    if (busy) return;
    setMessages([]);
    setDraft("");
    setPendingShare(null);
    setError(null);
    setLastFailed(null);
    setCopiedMessage(null);
    setAnnouncement(
      "Conversation cleared. Start a new chat whenever you like.",
    );
    shouldFollowRef.current = true;
  }

  function removeContext(item: ContextItem) {
    setPendingShare((current) =>
      current
        ? {
            ...current,
            preview: current.preview.filter((entry) => entry.id !== item.id),
          }
        : current,
    );
    if (item.kind === "task")
      setTaskIds((current) => current.filter((id) => id !== item.sourceId));
    else setGoalIds((current) => current.filter((id) => id !== item.sourceId));
  }

  function retry() {
    if (!lastFailed || busy) return;
    setDraft(lastFailed.prompt);
    if (lastFailed.context.length) {
      setPendingShare({
        prompt: lastFailed.prompt,
        preview: lastFailed.context,
        retry: true,
      });
      return;
    }
    void send(lastFailed.prompt, [], true);
  }

  async function copyResponse(content: string, messageIndex: number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMessage(messageIndex);
      setAnnouncement("Little Genie response copied to the clipboard.");
    } catch {
      setError(
        "This browser could not copy the response. Select the text to copy it manually.",
      );
    }
  }

  function preparePrompt(prompt: string) {
    setDraft(prompt);
    setError(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function scrollToLatest() {
    shouldFollowRef.current = true;
    endRef.current?.scrollIntoView?.({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "end",
    });
    setShowLatest(false);
  }

  const panel = presentation === "panel";

  return (
    <div className={`page starmind-page ${panel ? "starmind-panel-page" : ""}`}>
      <header
        className={`starmind-heading ${panel ? "starmind-panel-heading" : ""}`}
      >
        <div>
          <p className="eyebrow">
            <Sparkles size={15} aria-hidden="true" />
            <span>Your gentle everyday AI companion</span>
          </p>
          <h1 id={panel ? "genie-title" : undefined}>Little Genie</h1>
          <p>
            Make a plan, untangle a task, or explore what you want to learn.
          </p>
        </div>
        <div className="starmind-page-actions">
          {panel && (
            <button
              className="starmind-context-toggle"
              type="button"
              aria-expanded={contextExpanded}
              aria-controls="starmind-context-panel"
              onClick={() => setContextExpanded((value) => !value)}
            >
              <BookOpen size={15} aria-hidden="true" />
              {contextExpanded ? "Hide context" : "Add context"}
            </button>
          )}
          <button
            className="button secondary starmind-clear"
            type="button"
            onClick={newChat}
            disabled={!messages.length || busy}
            aria-label="Clear conversation"
          >
            <X size={16} aria-hidden="true" />
            <span>Clear conversation</span>
          </button>
        </div>
      </header>

      {!canSend && (
        <div className="starmind-unavailable" role="status">
          <p>{unavailableMessage}</p>
          {!checkingProvider && !provider?.enabled && (
            <Link to="/settings">Open Settings</Link>
          )}
        </div>
      )}
      {canSend && (
        <p className="starmind-ready" role="status">
          <Check size={15} aria-hidden="true" /> {unavailableMessage}
        </p>
      )}

      <div className="starmind-layout">
        <section
          className="surface starmind-chat"
          aria-label="Little Genie conversation"
        >
          <div
            ref={messagesRef}
            className="starmind-messages"
            role="log"
            aria-label="Conversation messages"
            aria-live="off"
            onScroll={handleMessagesScroll}
          >
            {!messages.length && (
              <div className="starmind-welcome">
                <span className="starmind-orb" aria-hidden="true">
                  <GenieMascot />
                </span>
                <h2>What would you like help with?</h2>
                <p>
                  A little help with questions, study ideas, and next steps.
                  Choose a prompt to edit, or write your own.
                </p>
                <div className="starmind-quick-actions">
                  {quickActions.map(([label, prompt]) => (
                    <button
                      key={label}
                      type="button"
                      className="button secondary"
                      disabled={busy}
                      onClick={() => preparePrompt(prompt)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message, index) => (
              <article
                className={`starmind-message ${message.role} ${message.incomplete ? "incomplete" : ""}`}
                key={`${index}-${message.role}`}
              >
                <div className="starmind-message-head">
                  <span className="starmind-message-label">
                    {message.role === "assistant" ? "Little Genie" : "You"}
                  </span>
                  {message.incomplete && (
                    <span className="starmind-incomplete-label">
                      {busy ? "Response in progress" : "Incomplete response"}
                    </span>
                  )}
                  {message.role === "assistant" && (
                    <button
                      className="starmind-copy"
                      type="button"
                      aria-label={`Copy Little Genie response ${
                        messages
                          .slice(0, index + 1)
                          .filter(({ role }) => role === "assistant").length
                      }`}
                      onClick={() => void copyResponse(message.content, index)}
                    >
                      <Copy size={14} aria-hidden="true" />
                      {copiedMessage === index ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                {message.role === "assistant" ? (
                  <Markdown content={message.content} />
                ) : (
                  <p className="starmind-user-copy">{message.content}</p>
                )}
              </article>
            ))}
            {busy && (
              <div className="starmind-thinking" role="status">
                <LoaderCircle
                  size={17}
                  className="starmind-spinner"
                  aria-hidden="true"
                />
                Little Genie is replying…
                <button
                  className="starmind-cancel"
                  type="button"
                  onClick={() => requestAbort.current?.abort()}
                >
                  <CircleStop size={16} aria-hidden="true" /> Stop response
                </button>
              </div>
            )}
            {error && (
              <div className="starmind-error" role="alert">
                <p>{error}</p>
                {lastFailed && canSend && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={retry}
                    disabled={busy}
                  >
                    <RotateCw size={15} aria-hidden="true" /> Retry request
                  </button>
                )}
              </div>
            )}
            {showLatest && (
              <button
                className="starmind-latest"
                type="button"
                onClick={scrollToLatest}
              >
                Scroll to latest
              </button>
            )}
            <div ref={endRef} />
          </div>
          {messages.length > 0 && (
            <div className="starmind-inline-actions" aria-label="Quick prompts">
              {quickActions.slice(0, 3).map(([label, prompt]) => (
                <button
                  key={label}
                  type="button"
                  className="starmind-chip"
                  disabled={busy}
                  onClick={() => preparePrompt(prompt)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {pendingShare && (
            <section
              className="starmind-share-review"
              role="group"
              aria-label="Review selected information before sharing"
            >
              <h2>Review before sharing</h2>
              <p>
                {pendingShare.preview.length
                  ? "The details below will be sent to Google Gemini for this request only. If the configured project uses Free tier, Google may use that content to improve its products. TA-DA cannot verify the project's billing settings or guarantee zero provider charges."
                  : "You removed the selected details. Only your typed prompt will be sent if you continue."}
              </p>
              {pendingShare.preview.length ? (
                <ul>
                  {pendingShare.preview.map((item) => (
                    <li key={item.id}>
                      <span>{item.text}</span>
                      <button
                        className="starmind-remove-context"
                        type="button"
                        aria-label={`Remove ${item.kind} ${item.title} from this request`}
                        onClick={() => removeContext(item)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No application details will be sent with this request.</p>
              )}
              <div className="starmind-share-actions">
                <button
                  className="button primary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void send(
                      pendingShare.prompt,
                      pendingShare.preview,
                      Boolean(pendingShare.retry),
                    )
                  }
                >
                  {pendingShare.preview.length
                    ? "Send once with selected context"
                    : "Send prompt only"}
                </button>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => setPendingShare(null)}
                >
                  Cancel
                </button>
              </div>
            </section>
          )}
          <form
            className="starmind-composer"
            onSubmit={(event) => {
              event.preventDefault();
              void submit(draft);
            }}
          >
            <label className="sr-only" htmlFor="starmind-prompt">
              Message Little Genie
            </label>
            <textarea
              ref={inputRef}
              id="starmind-prompt"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask Little Genie anything…"
              rows={2}
              maxLength={4000}
              disabled={busy}
              aria-describedby="starmind-provider-note"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit(draft);
                }
              }}
            />
            <button
              className="button primary starmind-send"
              type="submit"
              disabled={busy || !draft.trim() || !canSend}
              aria-label="Send message"
            >
              {busy ? (
                <LoaderCircle
                  size={18}
                  className="starmind-spinner"
                  aria-hidden="true"
                />
              ) : (
                <ArrowUp size={19} aria-hidden="true" />
              )}
            </button>
            <small>Enter to send · Shift+Enter for a new line</small>
          </form>
          <p className="starmind-provider-note" id="starmind-provider-note">
            When you press Send, your prompt and any context you explicitly
            approve go to Google Gemini. If the project uses Free tier, Google
            may use prompts and responses to improve its products. TA-DA cannot
            verify the project's billing settings or guarantee zero provider
            charges. Keep passwords, keys, journals, moods, private notes, and
            other sensitive information out of prompts. Little Genie offers
            general suggestions; it is not a therapist or medical professional
            and cannot change your TA-DA records.
          </p>
          <footer className="starmind-powered">
            Powered by <strong>Google Gemini</strong>
          </footer>
        </section>

        <aside
          className="surface starmind-context"
          id="starmind-context-panel"
          aria-label="Optional application context"
          hidden={panel && !contextExpanded}
        >
          <div className="starmind-context-heading">
            <BookOpen size={18} />
            <div>
              <h2>Optional context</h2>
              <p>
                Select details, then approve the preview before they are shared.
              </p>
            </div>
          </div>
          <p className="starmind-privacy-note">
            <Check size={15} /> Selection alone never sends data.
          </p>
          <fieldset>
            <legend>Open tasks</legend>
            {!availableTasks.length ? (
              <p className="muted">No open tasks are available.</p>
            ) : (
              <div className="starmind-check-list">
                {availableTasks.map((task) => (
                  <label key={task.id}>
                    <input
                      type="checkbox"
                      checked={taskIds.includes(task.id)}
                      onChange={() => toggle(taskIds, task.id, setTaskIds)}
                    />
                    <span>
                      {task.title}
                      <small>{task.priority} priority</small>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend>Study or plan goals</legend>
            <label className="starmind-select-label" htmlFor="starmind-plan">
              Choose a plan
            </label>
            <select
              id="starmind-plan"
              value={planId}
              onChange={(event) => {
                const id = event.target.value;
                setPlanId(id);
                setGoalIds([]);
                selectPlan(id || null);
              }}
            >
              <option value="">Select a plan…</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.title}
                </option>
              ))}
            </select>
            {planId && !availableGoals.length && (
              <p className="muted">This plan has no saved goals yet.</p>
            )}
            {!!availableGoals.length && (
              <div className="starmind-check-list">
                {availableGoals.map((goal) => (
                  <label key={goal.id}>
                    <input
                      type="checkbox"
                      checked={goalIds.includes(goal.id)}
                      onChange={() => toggle(goalIds, goal.id, setGoalIds)}
                    />
                    <span>
                      {goal.title}
                      <small>
                        {goal.value} / {goal.target} {goal.unit}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <p className="starmind-private-note">
            Journals, mood entries, reflections, and private notes are never
            loaded as context. Selected task titles and goal measures are sent
            only after you approve a one-time preview. TA-DA does not apply AI
            suggestions to tasks or plans.
          </p>
        </aside>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
