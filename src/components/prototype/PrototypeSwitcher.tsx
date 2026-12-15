// PROTOTYPE — throwaway. Lives on the prototype/expand-details branch only;
// never merge to master. A floating bar that flips between the variants of a
// UI prototype through the `?variant=` search param. Hidden in production.
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import styled from "styled-components";

// Inverted ink-on-paper so it reads as tooling laid over the page, not as
// part of the design being judged.
const Bar = styled.div`
  position: fixed;
  left: 50%;
  bottom: 16px;
  z-index: 1000;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: ${({ theme }) => theme.colors.ink};
  color: ${({ theme }) => theme.colors.canvas};
  box-shadow: ${({ theme }) => theme.shadow.pop};
  font-family: ${({ theme }) => theme.typography.control.family};
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
`;

const Arrow = styled.button`
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;

  &:hover {
    background: ${({ theme }) => theme.colors.inkSoft};
    color: ${({ theme }) => theme.colors.ink};
  }
`;

const Label = styled.span`
  padding: 0 8px;
`;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable);

export function PrototypeSwitcher({
  variants,
}: {
  variants: { key: string; name: string }[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const current = searchParams.get("variant") ?? variants[0]?.key;
  const index = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current),
  );

  const go = (step: number) => {
    const next = variants[(index + step + variants.length) % variants.length];
    if (!next) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("variant", next.key);
    router.replace(`${window.location.pathname}?${params.toString()}`, {
      scroll: false,
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (process.env.NODE_ENV === "production") return null;
  const variant = variants[index];

  return (
    <Bar role="group" aria-label="Prototype variants" data-prototype-switcher>
      <Arrow type="button" aria-label="Previous variant" onClick={() => go(-1)}>
        ◀
      </Arrow>
      <Label>
        Prototype {variant?.key} ({variant?.name})
      </Label>
      <Arrow type="button" aria-label="Next variant" onClick={() => go(1)}>
        ▶
      </Arrow>
    </Bar>
  );
}
