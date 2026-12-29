import { WorkspaceForm } from '../workspace-form';

export default function Home() {
  return (
    <main className="mx-auto grid min-h-screen max-w-5xl content-center gap-10 px-6 py-14 sm:px-12 lg:grid-cols-[1fr_1.15fr] lg:items-center">
      <div>
        <p className="mb-3 font-bold tracking-widest text-teal-800">VENTURE</p>
        <h1 className="mb-4 max-w-sm text-5xl leading-tight font-semibold tracking-tight">Learning workspaces</h1>
        <p className="max-w-sm text-lg leading-relaxed text-slate-700">Use an invited development account to check access to a student, organisation or platform admin workspace.</p>
      </div>
      <WorkspaceForm />
    </main>
  );
}
