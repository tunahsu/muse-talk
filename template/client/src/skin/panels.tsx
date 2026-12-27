// The three panels: the conversation so far, what the character remembers, and
// the settings. A sheet from the bottom on a phone, a card at the side on a
// wide screen.
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Actions } from "../../../server/src/actions";
import { hasVoice, joinSentences } from "../../../server/src/talk";
import { api } from "../api";
import { faceOf } from "../core/faces";
import { talk, type CharacterSettings, type TalkState, type TtsEngine, type TtsLang, type Turn } from "../core/talk";
import { text, withReason } from "../core/text";
import { ICONS } from "./icons";
import { SCENE_CHOICES, type SceneChoice } from "./scene";

const FIELDS = actionFields<typeof Actions>();

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <section className="panel" aria-label={title}>
        <span className="tape tape-l" aria-hidden="true" />
        <span className="tape tape-r" aria-hidden="true" />
        <div className="panel-paper">
          <header>
            <h2>
              <span className="panel-paw" aria-hidden="true">{ICONS.paw}</span>
              {title}
            </h2>
            <button className="round panel-close" aria-label={text.close} onClick={onClose}>
              {ICONS.close}
            </button>
          </header>
          <div className="panel-body">{children}</div>
        </div>
      </section>
    </>
  );
}

// ---------- the conversation ----------

function Reply({ turn, speaking, busy }: { turn: Turn; speaking: boolean; busy: boolean }) {
  if (!turn.segments) {
    return <p className="hint">{turn.error ? withReason(text.notDelivered, turn.error) : text.noReply}</p>;
  }
  return (
    <div className="reply">
      <img src={faceOf(turn.segments[0]?.emotion ?? "neutral")} alt="" />
      <div>
        <p>{joinSentences(turn.segments)}</p>
        <button className="button small" disabled={busy} onClick={() => (speaking ? talk.stop() : talk.replay(turn.id))}>
          {speaking ? ICONS.stop : ICONS.play}
          {speaking ? text.stop : text.replay}
        </button>
      </div>
    </div>
  );
}

function sessionDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The conversations: switch, start, rename or delete a session, and read
 * the current one's log below. Each session's turns are its own. */
export function SessionPanel({ state, onClose }: { state: TalkState; onClose: () => void }) {
  const end = useRef<HTMLDivElement | null>(null);
  const last = state.turns.at(-1);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [deleting, setDeleting] = useState<number | null>(null);
  // Opening the panel (or switching session) lands on the session list at
  // the top; only a reply arriving while it is open scrolls to the log.
  const seenTurn = useRef<number | null>(null);
  useEffect(() => {
    const body = end.current?.closest(".panel-body");
    if (body) body.scrollTop = 0;
    seenTurn.current = last?.id ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.sessionId]);
  useEffect(() => {
    if (last && seenTurn.current !== null && last.id !== seenTurn.current) {
      const body = end.current?.closest(".panel-body");
      if (body) body.scrollTop = body.scrollHeight;
    }
    if (last) seenTurn.current = last.id;
  }, [last?.id, last?.repliedAt]);
  const current = state.sessions.find((s) => s.id === state.sessionId);
  return (
    <Panel title={text.sessions} onClose={onClose}>
      <button className="button primary new-session" onClick={() => void talk.newSession()}>
        {ICONS.plus}
        {text.newSession}
      </button>
      <ul className="session-list">
        {state.sessions.map((session) => {
          const active = session.id === state.sessionId;
          return (
            <li key={session.id} className={active ? "is-active" : ""}>
              {renaming === session.id ? (
                <form
                  className="session-rename"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void talk.renameSession(session.id, draftTitle);
                    setRenaming(null);
                  }}
                >
                  <input
                    {...FIELDS.renameSession.title}
                    value={draftTitle}
                    aria-label={text.renameSession}
                    ref={(el) => el?.focus({ preventScroll: true })}
                    onChange={(e) => setDraftTitle(e.target.value)}
                  />
                  <button className="button small" type="submit">
                    {text.renameSession}
                  </button>
                  <button className="button small" type="button" onClick={() => setRenaming(null)}>
                    {text.cancel}
                  </button>
                </form>
              ) : (
                <>
                  <button
                    className="session-main"
                    aria-current={active ? "true" : undefined}
                    aria-label={session.title}
                    onClick={() => void talk.switchSession(session.id)}
                  >
                    <span className="session-title">{session.title}</span>
                    <span className="session-meta">
                      {active && <em className="session-now">{text.currentSession}</em>}
                      {sessionDate(session.updatedAt)}・{session.turnCount}
                      {text.turnCountUnit}
                      {session.summary ? `・${text.summaryKept}` : ""}
                    </span>
                  </button>
                  <span className="session-actions">
                    <button
                      className="round session-act"
                      aria-label={`${text.renameSession} ${session.title}`}
                      onClick={() => {
                        setDraftTitle(session.title);
                        setRenaming(session.id);
                        setDeleting(null);
                      }}
                    >
                      {ICONS.pencil}
                    </button>
                    {deleting === session.id ? (
                      <button
                        className="button small danger"
                        onClick={() => {
                          setDeleting(null);
                          void talk.deleteSession(session.id);
                        }}
                      >
                        {text.deleteSessionAsk}
                      </button>
                    ) : (
                      <button
                        className="button small"
                        aria-label={`${text.deleteSession} ${session.title}`}
                        onClick={() => setDeleting(session.id)}
                      >
                        {text.delete}
                      </button>
                    )}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {current?.summary && (
        <div className="session-summary">
          <h3>{text.summaryKept}</h3>
          <p>{current.summary}</p>
        </div>
      )}
      {state.loaded && state.turns.length === 0 && <p className="hint">{text.noTurns}</p>}
      {state.turns.map((turn) => (
        <article key={turn.id}>
          <p className="said">{turn.userText}</p>
          <Reply turn={turn} speaking={state.speakingTurn === turn.id} busy={state.mood === "waiting"} />
        </article>
      ))}
      <div ref={end} />
    </Panel>
  );
}

// ---------- what she remembers ----------

type Memory = { id: number; text: string };

export function MemoryPanel({ onClose }: { onClose: () => void }) {
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api.listMemories({}).then(
      (r) => setMemories(r.memories),
      () => setFailed(true),
    );
  }, []);
  async function forget(id: number) {
    await api.forget({ id });
    setMemories((old) => old?.filter((m) => m.id !== id) ?? null);
  }
  return (
    <Panel title={text.memory} onClose={onClose}>
      {failed && <p className="hint">{text.memoriesFailed}</p>}
      {memories?.length === 0 && <p className="hint">{text.noMemories}</p>}
      <ul>
        {memories?.map((memory) => (
          <li key={memory.id}>
            <span>{memory.text}</span>
            <button className="button small" onClick={() => void forget(memory.id)}>
              {text.forget}
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------- calendar ----------

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function CalendarPanel({ now, onClose }: { now: Date; onClose: () => void }) {
  const [cursor, setCursor] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const isToday = (day: number) =>
    year === now.getFullYear() && month === now.getMonth() && day === now.getDate();
  return (
    <Panel title={text.calendar} onClose={onClose}>
      <div className="cal-head">
        <button className="round" aria-label={text.prevMonth} onClick={() => setCursor(new Date(year, month - 1, 1))}>
          {ICONS.send}
        </button>
        <h3>
          {year} 年 {month + 1} 月
        </h3>
        <button className="round cal-next" aria-label={text.nextMonth} onClick={() => setCursor(new Date(year, month + 1, 1))}>
          {ICONS.send}
        </button>
      </div>
      <div className="cal-grid cal-week" aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((day, i) =>
          day === null ? (
            <span key={`blank-${i}`} />
          ) : (
            <span key={day} className={isToday(day) ? "is-today" : ""} aria-current={isToday(day) ? "date" : undefined}>
              {day}
            </span>
          ),
        )}
      </div>
      <p className="hint cal-today">
        {now.getMonth() + 1} 月 {now.getDate()} 日 星期{WEEKDAYS[now.getDay()]}・
        {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
      </p>
    </Panel>
  );
}

// ---------- settings ----------

/** The soul editor: who she is and how she talks. The same stored settings
 * she edits herself through updateCharacter when asked in conversation, so
 * this always opens on the current version, hers included. */
const SOUL_FIELDS: { key: keyof CharacterSettings; label: () => string; rows?: number }[] = [
  { key: "name", label: () => text.soulName },
  { key: "firstPerson", label: () => text.soulFirstPerson },
  { key: "userName", label: () => text.soulUserName },
  { key: "greeting", label: () => text.soulGreeting, rows: 2 },
  { key: "persona", label: () => text.soulPersona, rows: 5 },
  { key: "speakingStyle", label: () => text.soulSpeakingStyle, rows: 5 },
];

function SoulEditor() {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<CharacterSettings | null>(null);
  const [draft, setDraft] = useState<CharacterSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    let live = true;
    api.getCharacter({}).then(
      ({ character }) => {
        if (!live) return;
        setSaved(character);
        setDraft(character);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);
  const dirty = !!saved && !!draft && SOUL_FIELDS.some(({ key }) => draft[key] !== saved[key]);
  async function save(patch: Partial<CharacterSettings>) {
    setBusy(true);
    setFeedback(null);
    try {
      const character = await talk.updateCharacter(patch);
      setSaved(character);
      setDraft(character);
      setFeedback(text.soulSaved);
    } catch {
      setFeedback(text.soulSaveFailed);
    } finally {
      setBusy(false);
      setResetting(false);
    }
  }
  return (
    <div className="setting soul-setting">
      <button
        className="soul-toggle"
        aria-expanded={open}
        aria-controls="soul-editor-body"
        aria-label={text.soul}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{text.soul}</span>
        <span className="soul-chevron" aria-hidden="true">{ICONS.send}</span>
      </button>
      <div id="soul-editor-body" className="soul-body" hidden={!open}>
      <p>{text.soulNote}</p>
      {failed && <p className="hint">{text.soulFailed}</p>}
      {draft && (
        <form
          className="soul-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (dirty && !busy) void save(draft);
          }}
        >
          {SOUL_FIELDS.map(({ key, label, rows }) => (
            <label key={key} className="soul-field">
              <span>{label()}</span>
              {rows ? (
                <textarea
                  {...FIELDS.updateCharacter[key]}
                  aria-label={label()}
                  rows={rows}
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
              ) : (
                <input
                  {...FIELDS.updateCharacter[key]}
                  aria-label={label()}
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
              )}
            </label>
          ))}
          <div className="choices soul-actions">
            <button className="button primary" type="submit" disabled={!dirty || busy}>
              {text.soulSave}
            </button>
            {resetting ? (
              <>
                <button
                  className="button danger"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save({ name: "", firstPerson: "", userName: "", greeting: "", persona: "", speakingStyle: "" })
                  }
                >
                  {text.soulResetAsk}
                </button>
                <button className="button" type="button" onClick={() => setResetting(false)}>
                  {text.cancel}
                </button>
              </>
            ) : (
              <button className="button" type="button" disabled={busy} onClick={() => setResetting(true)}>
                {text.soulReset}
              </button>
            )}
          </div>
          {feedback && (
            <p className="soul-feedback" aria-live="polite">
              {feedback}
            </p>
          )}
        </form>
      )}
      </div>
    </div>
  );
}

function ClearHistory() {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="button" onClick={() => setAsking(true)}>
        {text.clear}
      </button>
    );
  }
  return (
    <div className="choices">
      <button className="button danger" onClick={() => void talk.clearHistory().then(() => setAsking(false))}>
        {text.clearAll}
      </button>
      <button className="button" onClick={() => setAsking(false)}>
        {text.cancel}
      </button>
    </div>
  );
}

export function SettingsPanel({
  voiceOn,
  ttsEngine,
  ttsLang,
  idleOn,
  scene,
  onScene,
  onClose,
}: {
  voiceOn: boolean;
  ttsEngine: TtsEngine;
  ttsLang: TtsLang;
  idleOn: boolean;
  scene: SceneChoice;
  onScene: (value: SceneChoice) => void;
  onClose: () => void;
}) {
  return (
    <Panel title={text.settings} onClose={onClose}>
      {hasVoice && (
        <div className="setting inline">
          <div>
            <h3>{text.voice}</h3>
            <p>{text.voiceNote}</p>
          </div>
          <button
            role="switch"
            className="switch"
            aria-checked={voiceOn}
            aria-label={text.voice}
            onClick={() => void talk.setVoice(!voiceOn)}
          />
        </div>
      )}
      {hasVoice && (
        <div className="setting">
          <h3>{text.ttsEngine}</h3>
          <p>{text.ttsEngineNote}</p>
          <div className="segments segments-2" role="group" aria-label={text.ttsEngine}>
            <button aria-pressed={ttsEngine === "local"} onClick={() => void talk.setTtsEngine("local")}>
              {text.ttsLocal}
            </button>
            <button aria-pressed={ttsEngine === "cloud"} onClick={() => void talk.setTtsEngine("cloud")}>
              {text.ttsCloud}
            </button>
          </div>
        </div>
      )}
      {hasVoice && (
        <div className="setting" style={ttsEngine === "cloud" ? undefined : { opacity: 0.55 }}>
          <h3>{text.ttsLang}</h3>
          <p>{text.ttsLangNote}</p>
          <div className="segments segments-2" role="group" aria-label={text.ttsLang}>
            <button aria-pressed={ttsLang === "zh"} onClick={() => void talk.setTtsLang("zh")}>
              {text.langZh}
            </button>
            <button aria-pressed={ttsLang === "ja"} onClick={() => void talk.setTtsLang("ja")}>
              {text.langJa}
            </button>
          </div>
        </div>
      )}
      <div className="setting inline">
        <div>
          <h3>{text.idleActions}</h3>
          <p>{text.idleActionsNote}</p>
        </div>
        <button
          role="switch"
          className="switch"
          aria-checked={idleOn}
          aria-label={text.idleActions}
          onClick={() => void talk.setIdle(!idleOn)}
        />
      </div>
      <div className="setting">
        <h3>{text.roomTime}</h3>
        <p>{text.roomTimeNote}</p>
        <div className="segments" role="group" aria-label={text.roomTime}>
          {SCENE_CHOICES.map((value) => (
            <button key={value} aria-pressed={scene === value} onClick={() => onScene(value)}>
              {text[value]}
            </button>
          ))}
        </div>
      </div>
      <div className="setting">
        <h3>{text.history}</h3>
        <p>{text.historyNote}</p>
        <ClearHistory />
      </div>
      <SoulEditor />
    </Panel>
  );
}
