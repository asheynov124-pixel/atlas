"use client";

import { Component, type ReactNode } from "react";

type Props = { where: string; onHome: () => void; onBackUp: () => void; onClose?: () => void; children: ReactNode };

/** If one screen breaks, only that screen does. Going somewhere else tries again. */
export class Guard extends Component<Props, { broke: string | null }> {
  state = { broke: null as string | null };

  static getDerivedStateFromProps(p: Props, s: { broke: string | null }) {
    return s.broke !== null && s.broke !== p.where ? { broke: null } : null;
  }

  componentDidCatch(e: unknown) {
    console.error("A screen broke", e);
    this.setState({ broke: this.props.where });
  }

  render() {
    if (this.state.broke === null) return this.props.children;
    return (
      <section className="main on broke" role="alert">
        <h2>This page hit a problem.</h2>
        <p>Your chats are safe. Back them up if you&apos;re worried, then carry on from another page.</p>
        <div className="acts">
          <button className="btn go" onClick={() => (this.props.where === "#/" ? this.setState({ broke: null }) : this.props.onHome())}>
            {this.props.where === "#/" ? "Try again" : "Front page"}
          </button>
          <button className="btn" onClick={this.props.onBackUp}>
            Back up chats
          </button>
          {this.props.onClose && (
            <button className="btn" onClick={this.props.onClose}>
              Close this screen
            </button>
          )}
        </div>
      </section>
    );
  }
}
