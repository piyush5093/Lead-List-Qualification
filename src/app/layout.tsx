import type { Metadata } from "next";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "roister — Lead List Qualification",
  description: "Outbound sales lead qualification and data-cleaning pipeline",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased bg-[#F8FAFC] text-[#0F172A]">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
