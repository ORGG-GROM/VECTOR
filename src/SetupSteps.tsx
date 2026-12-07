const steps = [
  ["Select installation", "Detect or enter Data.p4k."],
  ["Read local statistics", "Activate the installed build’s dataset."],
  ["Import ship models", "Choose ships and run the import queue."],
  ["Calculate", "Select an imported target in Fire Solution."],
] as const;

export function SetupSteps({ current }: { current: number }) {
  return <ol className="setup-steps" aria-label="First startup steps">
    {steps.map(([title, detail], i) => <li key={title} className={i + 1 < current ? "complete" : i + 1 === current ? "current" : "upcoming"} aria-current={i + 1 === current ? "step" : undefined}>
      <span className="setup-number">{i + 1}</span>
      <div><strong>{title}{i + 1 < current && <span className="setup-done"> · Done</span>}</strong><small>{detail}</small></div>
    </li>)}
  </ol>;
}
