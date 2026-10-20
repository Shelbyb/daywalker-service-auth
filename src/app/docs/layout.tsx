import { Navbar } from "@/components/layout/Navbar";


export default function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-slate-950">
      <Navbar />
      {children}
    </div>
  );
}
