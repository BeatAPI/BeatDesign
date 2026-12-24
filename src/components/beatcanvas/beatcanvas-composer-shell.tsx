import { Textarea } from '@/components/ui/textarea';
import { useTranslations } from '@/core/workspace-lib/shims/next-intl';
import { cn } from '@/lib/utils';
import type { CanvasGenerationCard } from '@/core/beatcanvas/canvas-types';
import {
  filterCanvasReferenceMentions,
  findActiveCanvasReferenceMention,
  insertCanvasReferenceMention,
  type ActiveCanvasReferenceMention,
  type CanvasReferenceMention,
} from '@/core/beatcanvas/reference-mentions';
import { ArrowUp, FileText, Image, Loader2, Video, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';

import {
  stopComposerEvent,
  stopComposerKeyboardEvent,
} from './beatcanvas-composer-utils';
import {
  composerCardClassName,
  composerGenerateButtonClassName,
} from '@/components/app/composer-styles';
import type {
  CanvasLabels,
  BeatCanvasComposerPresentation,
} from './beatcanvas-front-layer-context';

const keepOptionInView = (option: HTMLButtonElement | null) =>
  option?.scrollIntoView({ block: 'nearest' });

export function BeatCanvasComposerShell({
  activeDraftCard,
  children,
  composerRef,
  isDraftBusy,
  isPromptComposing,
  labels,
  onActiveComposerCardIdChange,
  onComposerFocusChange,
  onComposerPointerChange,
  onPromptChange,
  onPromptCommit,
  onGenerateDraft,
  onPromptCompositionChange,
  primaryButtonLabel: primaryButtonLabelOverride,
  promptCharacterCount,
  promptCharacterLimit,
  promptInputValue,
  promptPlaceholder,
  presentation,
  promptAccessory,
  promptReferences = [],
  position,
  takeCount: _takeCount = 0,
  generationBlockers = [],
}: {
  activeDraftCard: CanvasGenerationCard;
  children: ReactNode;
  composerRef: RefObject<HTMLElement | null>;
  isDraftBusy: boolean;
  isPromptComposing: boolean;
  labels: CanvasLabels;
  onActiveComposerCardIdChange: (cardId: string | null) => void;
  onComposerFocusChange?: (isFocusWithinComposer: boolean) => void;
  onComposerPointerChange?: (isPointerWithinComposer: boolean) => void;
  onPromptChange: (nextPrompt: string) => void;
  onPromptCommit: (nextPrompt: string) => void;
  onGenerateDraft: (draftId: string) => void;
  onPromptCompositionChange: (composing: boolean) => void;
  primaryButtonLabel?: string;
  promptCharacterCount: number;
  promptCharacterLimit: number;
  promptInputValue: string;
  promptPlaceholder: string;
  presentation?: BeatCanvasComposerPresentation | null;
  promptAccessory?:
    | ReactNode
    | ((insertReferenceMention: (alias: string) => void) => ReactNode);
  promptReferences?: Array<
    CanvasReferenceMention & { thumbnailUrl: string | null }
  >;
  position?: { left: number; top: number } | null;
  takeCount?: number;
  generationBlockers?: readonly string[];
}) {
  const blockerDescriptionId = useId();
  const mediaT = useTranslations('Common.media');
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [activeMention, setActiveMention] =
    useState<ActiveCanvasReferenceMention | null>(null);
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
  const primaryButtonLabel =
    primaryButtonLabelOverride ??
    (isDraftBusy ? labels.generatingLabel : labels.generateLabel);
  const isPrimaryDisabled =
    isDraftBusy || isPromptComposing || generationBlockers.length > 0;
  const mentionOptions = activeMention
    ? filterCanvasReferenceMentions({
        mentions: promptReferences,
        query: activeMention.query,
      })
    : [];
  // The menu opens below the prompt, or above when the list (47px a row) does
  // not fit there, and scrolls to keep every reference reachable.
  const promptBox =
    activeMention && promptInputRef.current?.getBoundingClientRect();
  const canvasBox =
    activeMention && composerRef.current?.offsetParent?.getBoundingClientRect();
  const roomAbove = promptBox && canvasBox ? promptBox.top - canvasBox.top : 0;
  const roomBelow =
    promptBox && canvasBox ? canvasBox.bottom - promptBox.bottom : 0;
  const opensAbove =
    roomAbove > roomBelow &&
    roomBelow < Math.min(360, promptReferences.length * 47 + 14) + 16;

  const selectReferenceMention = (
    alias: string,
    mention: ActiveCanvasReferenceMention | null
  ) => {
    const input = promptInputRef.current;
    const selectionStart = input?.selectionStart ?? promptInputValue.length;
    const selectionEnd = input?.selectionEnd ?? selectionStart;
    const result = insertCanvasReferenceMention({
      prompt: promptInputValue,
      alias,
      selectionStart,
      selectionEnd,
      activeMention: mention,
    });

    // Replacing the text drops any in-progress input method word without a
    // compositionend event, so end it here or the prompt is never saved.
    onPromptCompositionChange(false);
    onPromptCommit(result.prompt);
    setActiveMention(null);
    setSelectedMentionIndex(0);
    window.requestAnimationFrame(() => {
      promptInputRef.current?.focus();
      promptInputRef.current?.setSelectionRange(result.caret, result.caret);
    });
  };

  const renderedPromptAccessory =
    typeof promptAccessory === 'function'
      ? promptAccessory((alias) => selectReferenceMention(alias, null))
      : promptAccessory;

  return (
    <section
      ref={composerRef}
      className={cn(
        'beat-composer beat-pop-in pointer-events-auto absolute z-[60] isolate',
        composerCardClassName,
        'w-[min(560px,calc(100vw-32px))]',
        position ? '' : 'bottom-[98px] left-1/2 -translate-x-1/2'
      )}
      style={position ? { left: position.left, top: position.top } : undefined}
      onPointerDown={stopComposerEvent}
      onPointerDownCapture={stopComposerEvent}
      onPointerEnter={() => onComposerPointerChange?.(true)}
      onPointerLeave={() => onComposerPointerChange?.(false)}
      onFocusCapture={() => onComposerFocusChange?.(true)}
      onBlurCapture={(event) => {
        const nextFocusedElement = event.relatedTarget;
        if (
          nextFocusedElement instanceof Node &&
          event.currentTarget.contains(nextFocusedElement)
        ) {
          return;
        }
        onComposerFocusChange?.(false);
      }}
      // Bubble phase: the prompt must see its keys before they are kept from
      // the canvas shortcuts, or the @ menu ignores arrows, Enter and Escape.
      onKeyDown={stopComposerKeyboardEvent}
      onKeyUpCapture={stopComposerKeyboardEvent}
    >
      {/* ── Header row ── */}
      <div className="px-3.5 pt-3">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2">
          <div suppressHydrationWarning className="contents">
            {renderedPromptAccessory ? (
              <div
                data-composer-reference-row
                className="mb-1.5 flex min-h-7 min-w-0 items-center pl-2"
              >
                {renderedPromptAccessory}
              </div>
            ) : null}
            <div className="relative col-span-2 row-start-2">
              <Textarea
                ref={promptInputRef}
                value={promptInputValue}
                onChange={(event) => {
                  const nextPrompt = event.target.value;
                  onPromptChange(nextPrompt);
                  setActiveMention(
                    findActiveCanvasReferenceMention({
                      prompt: nextPrompt,
                      caret: event.target.selectionStart ?? nextPrompt.length,
                    })
                  );
                  setSelectedMentionIndex(0);
                }}
                onClick={(event) => {
                  setActiveMention(
                    findActiveCanvasReferenceMention({
                      prompt: event.currentTarget.value,
                      caret:
                        event.currentTarget.selectionStart ??
                        event.currentTarget.value.length,
                    })
                  );
                }}
                onKeyDown={(event) => {
                  // Enter and arrows belong to the input method mid-word.
                  if (event.nativeEvent.isComposing) return;
                  if (!activeMention || mentionOptions.length === 0) return;

                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    const direction = event.key === 'ArrowDown' ? 1 : -1;
                    setSelectedMentionIndex((current) =>
                      (current + direction + mentionOptions.length) %
                      mentionOptions.length
                    );
                    return;
                  }

                  if (event.key === 'Enter' || event.key === 'Tab') {
                    event.preventDefault();
                    const mention = mentionOptions[selectedMentionIndex];
                    if (mention) {
                      selectReferenceMention(mention.alias, activeMention);
                    }
                    return;
                  }

                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setActiveMention(null);
                  }
                }}
                onBlur={() => {
                  window.requestAnimationFrame(() => setActiveMention(null));
                }}
                onCompositionStart={() => {
                  onPromptCompositionChange(true);
                }}
                onCompositionEnd={(event) => {
                  if (!activeDraftCard || isDraftBusy) {
                    return;
                  }

                  onPromptCompositionChange(false);
                  onPromptCommit(event.currentTarget.value);
                }}
                placeholder={promptPlaceholder}
                readOnly={isDraftBusy}
                className="min-h-[56px] max-h-[180px] resize-none overflow-y-auto border-0 bg-transparent pl-2 pr-0 py-0 text-[14px] font-medium leading-[1.6] shadow-none outline-none placeholder:text-[14px] placeholder:font-normal focus:border-transparent focus:outline-none"
              />

              {activeMention && mentionOptions.length > 0 ? (
                <div
                  className={cn(
                    'beat-pop-in absolute left-2 z-50 w-[min(340px,calc(100vw-72px))] overflow-y-auto rounded-xl border border-white/10 bg-[var(--beat-surface-2)] p-1.5 shadow-[0_22px_54px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.04)]',
                    opensAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                  )}
                  style={{
                    maxHeight: Math.min(
                      360,
                      (opensAbove ? roomAbove : roomBelow) - 16
                    ),
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  {mentionOptions.map((mention, index) => {
                    const reference = promptReferences.find(
                      (item) => item.cardId === mention.cardId
                    );
                    return (
                      <button
                        key={mention.cardId}
                        ref={
                          index === selectedMentionIndex
                            ? keepOptionInView
                            : undefined
                        }
                        type="button"
                        onClick={() =>
                          selectReferenceMention(mention.alias, activeMention)
                        }
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition',
                          index === selectedMentionIndex
                            ? 'bg-white/[0.09] text-white'
                            : 'text-[var(--beat-text-2)] hover:bg-white/[0.06] hover:text-white'
                        )}
                      >
                        <span className="relative inline-flex size-8 shrink-0 overflow-hidden rounded-md bg-black/45">
                          {reference?.thumbnailUrl && mention.type === 'video' ? (
                            <video
                              src={reference.thumbnailUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="size-full object-cover"
                            />
                          ) : reference?.thumbnailUrl ? (
                            <img
                              src={reference.thumbnailUrl}
                              alt=""
                              draggable={false}
                              className="size-full object-cover"
                            />
                          ) : mention.type === 'video' ? (
                            <Video className="m-auto size-3.5" />
                          ) : (
                            <Image className="m-auto size-3.5" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-mono text-[11px] font-semibold text-[var(--beat-graph)]">
                            {mention.alias}
                          </span>
                          <span className="block truncate text-[12px] font-medium">
                            {mention.name}
                          </span>
                        </span>
                        <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-white/30">
                          {mediaT(mention.type)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>

          <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-2 pt-0.5">
            <span
              className={cn(
                'text-[10px] font-medium tabular-nums',
                promptCharacterCount >= promptCharacterLimit
                  ? 'text-[var(--beatcanvas-warning)]'
                  : 'text-[var(--beat-text-3)]'
              )}
            >
              {promptCharacterCount}/{promptCharacterLimit}
            </span>
            <button
              type="button"
              className="inline-flex size-7 items-center justify-center rounded-lg text-[var(--beat-text-3)] transition hover:bg-white/10 hover:text-white"
              onClick={() => onActiveComposerCardIdChange(null)}
              aria-label={labels.closeComposerLabel}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Footer: options + CTA ── */}
      <div className="px-3.5 pb-3 pt-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">{children}</div>

          <button
            type="button"
            onClick={() => {
              if (isPrimaryDisabled) return;
              onGenerateDraft(activeDraftCard.id);
            }}
            disabled={isPrimaryDisabled}
            aria-label={primaryButtonLabel}
            aria-describedby={
              generationBlockers.length ? blockerDescriptionId : undefined
            }
            className={cn(
              composerGenerateButtonClassName,
              'relative active:translate-y-px'
            )}
          >
            {isDraftBusy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ArrowUp className="size-3.5" />
            )}
          </button>
        </div>
        {generationBlockers.length > 0 && (
          <ul
            id={blockerDescriptionId}
            role="status"
            aria-live="polite"
            className="mt-3 space-y-1 text-xs text-[var(--beatcanvas-warning)]"
          >
            {generationBlockers.map((reason, index) => (
              <li key={`${index}:${reason}`}>{reason}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
