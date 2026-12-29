import * as React from "react";

const MOTION_ONLY_PROPS = ["initial", "animate", "exit", "transition", "variants", "whileTap"];

type StubProps = Record<string, unknown> & { children?: React.ReactNode };

const components = new Map<string, React.FC<StubProps>>();

function componentFor(tag: string): React.FC<StubProps> {
  const cached = components.get(tag);
  if (cached) return cached;
  const Stub: React.FC<StubProps> = ({ children, ...rest }) =>
    React.createElement(
      tag,
      Object.fromEntries(Object.entries(rest).filter(([key]) => !MOTION_ONLY_PROPS.includes(key))),
      children,
    );
  components.set(tag, Stub);
  return Stub;
}

export const AnimatePresence = ({ children }: { children: React.ReactNode }) => children;

export const motion = new Proxy({}, { get: (_target, tag: string) => componentFor(tag) });
