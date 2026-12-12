export default function JobProgress({ label, percent, migration }: {
  label: string;
  percent: number;
  migration?: boolean;
}) {
  const value = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  return (
    <div className={`job-progress${migration ? ' migration' : ''}`} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className="job-progress-fill" style={{ transform: `scaleX(${value / 100})` }} />
    </div>
  );
}
