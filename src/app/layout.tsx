import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "LMS Mahasiswa — Learning Management System",
  description:
    "Platform Learning Management System berbasis web untuk Super Admin, Dosen, dan Mahasiswa dengan Supabase & Next.js.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen antialiased bg-slate-50 text-slate-900">
        {children}
      </body>
    </html>
  );
}
