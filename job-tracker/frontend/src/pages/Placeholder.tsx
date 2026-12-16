import { EmptyState } from "../components/EmptyState";

export function Placeholder({ title, children }: { title: string; children: string }) {
  return (
    <section>
      <h1>{title}</h1>
      <div style={{ marginTop: 16 }}>
        <EmptyState title={children} />
      </div>
    </section>
  );
}
