import type { ReactNode } from "react";
import { Brand, Footer } from "./studio-ui";

type LegalPageProps = {
  title: string;
  updated: string;
  children: ReactNode;
};

export function LegalPage({ title, updated, children }: LegalPageProps) {
  return (
    <>
      <header className="site-header wrap">
        <Brand />
      </header>
      <main className="legal wrap">
        <h1>{title}</h1>
        <p className="text-gray-500">Last updated: {updated}</p>
        {children}
      </main>
      <Footer />
    </>
  );
}
