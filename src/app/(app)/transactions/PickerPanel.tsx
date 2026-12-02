"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styled from "styled-components";
import { hoverInk } from "@/lib/pointer";

// The category picker on a phone: a panel from the bottom of the screen over a
// dimmed page, in the look of the shared Drawer's phone sheet. Not the Drawer
// itself: that one is a form dialog, with a close cross, a footer and a body
// that scrolls its fields away, and it does not know about the keyboard.

/** Below this width the picker opens as a panel; the same break as Drawer's sheet. */
export const PHONE_QUERY = "(max-width: 767px)";

// How far the grab strip must be pulled down to close the panel.
const SWIPE_CLOSE_PX = 90;

/**
 * How much of the bottom of the layout viewport the on-screen keyboard
 * covers. iOS leaves the layout viewport alone when the keyboard rises and
 * shrinks only the visual one, so a panel fixed to the bottom would sit
 * under the keyboard without this.
 */
export function keyboardInset(
  innerHeight: number,
  visual: { height: number; offsetTop: number } | null,
): number {
  if (!visual) return 0;
  return Math.max(
    0,
    Math.round(innerHeight - visual.height - visual.offsetTop),
  );
}

const Scrim = styled.div`
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(15, 17, 22, 0.35);
`;

const Sheet = styled.div`
  position: fixed;
  left: 0;
  right: 0;
  z-index: 61;
  display: flex;
  flex-direction: column;
  background: ${({ theme }) => theme.colors.overlay};
  border-top: 1px solid ${({ theme }) => theme.colors.hairline};
  border-radius: ${({ theme }) => theme.rounded.sm}
    ${({ theme }) => theme.rounded.sm} 0 0;
  box-shadow: 0 -16px 48px rgba(15, 17, 22, 0.22);
  padding-bottom: env(safe-area-inset-bottom);
  overflow: hidden;
`;

const GripStrip = styled.div`
  display: flex;
  justify-content: center;
  padding: ${({ theme }) => theme.spacing.sm} 0 ${({ theme }) => theme.spacing.xs};
  touch-action: none;
  cursor: grab;
  flex-shrink: 0;
`;

const Grip = styled.span`
  width: 36px;
  height: 4px;
  border-radius: ${({ theme }) => theme.rounded.full};
  background: ${({ theme }) => theme.colors.hairlineStrong};
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spacing.sm};
  padding: 0 ${({ theme }) => theme.spacing.md}
    ${({ theme }) => theme.spacing.sm};
  flex-shrink: 0;
  touch-action: none;
`;

const Title = styled.h2`
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 16px;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.ink};
`;

const Cancel = styled.button`
  min-height: 44px;
  padding: 0 ${({ theme }) => theme.spacing.sm};
  border: 0;
  background: transparent;
  font-family: ${({ theme }) => theme.typography.bodyMd.family};
  font-size: 16px;
  font-weight: 600;
  color: ${({ theme }) => theme.colors.primary};
  cursor: pointer;
  ${hoverInk}
`;

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A modal panel from the foot of the screen that keeps itself above the
 * on-screen keyboard. Closes on Cancel, a tap on the dimmed page, a swipe
 * down or Esc; the caller decides where focus goes after.
 */
export function PickerPanel({ title, onClose, children }: Props) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState(0);
  const [visibleHeight, setVisibleHeight] = useState<number | null>(null);
  const dragFrom = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const visual = window.visualViewport;
    const fitToKeyboard = () => {
      setInset(keyboardInset(window.innerHeight, visual));
      setVisibleHeight(visual?.height ?? window.innerHeight);
    };
    fitToKeyboard();
    visual?.addEventListener("resize", fitToKeyboard);
    visual?.addEventListener("scroll", fitToKeyboard);
    window.addEventListener("resize", fitToKeyboard);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      visual?.removeEventListener("resize", fitToKeyboard);
      visual?.removeEventListener("scroll", fitToKeyboard);
      window.removeEventListener("resize", fitToKeyboard);
      document.body.style.overflow = overflow;
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onCloseRef.current();
      return;
    }
    if (e.key !== "Tab" || !sheetRef.current) return;
    const focusables =
      sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const dragTo = (dy: number) => {
    const sheet = sheetRef.current;
    if (sheet) sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const endDrag = (dy: number) => {
    dragFrom.current = null;
    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (dy > SWIPE_CLOSE_PX) onCloseRef.current();
  };
  const dragHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.target instanceof HTMLButtonElement) return;
      dragFrom.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragFrom.current !== null) dragTo(e.clientY - dragFrom.current);
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (dragFrom.current !== null) endDrag(e.clientY - dragFrom.current);
    },
    onPointerCancel: () => endDrag(0),
  };

  // The panel takes most of what the keyboard leaves, so the list beneath
  // the search always has room to show.
  const maxHeight =
    visibleHeight === null ? "85dvh" : Math.round(visibleHeight * 0.85);

  return createPortal(
    <>
      <Scrim
        aria-hidden="true"
        data-testid="picker-panel-scrim"
        onClick={() => onCloseRef.current()}
      />
      <Sheet
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="picker-panel"
        style={{ bottom: inset, maxHeight }}
        onKeyDown={onKeyDown}
      >
        <GripStrip data-testid="picker-panel-grip" {...dragHandlers}>
          <Grip />
        </GripStrip>
        <Head {...dragHandlers}>
          <Title>{title}</Title>
          <Cancel type="button" onClick={() => onCloseRef.current()}>
            Cancel
          </Cancel>
        </Head>
        {children}
      </Sheet>
    </>,
    document.body,
  );
}
