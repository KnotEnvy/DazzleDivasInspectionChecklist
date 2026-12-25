import { Component, type ReactNode } from "react";

/**
 * Contains a render or Convex query error to one section, so an optional panel
 * (or a public page) shows a fallback instead of blanking the whole screen.
 */
export class SectionErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
