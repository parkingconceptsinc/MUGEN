import { Component, type ReactNode } from "react";

export class AppRecovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="screen" role="alert"><h1>MUGEN needs to restart</h1>
      <p>Something interrupted this screen. Your saved library has not been cleared.</p>
      <button className="btn primary" onClick={() => window.location.reload()}>Restart app</button></main>;
  }
}

