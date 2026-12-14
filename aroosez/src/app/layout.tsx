import type { Metadata, Viewport } from "next";
import { Aref_Ruqaa, IBM_Plex_Sans_Arabic } from "next/font/google";
import type { ReactNode } from "react";
import { SCHOOL_NAME } from "@/lib/shared";
import "./globals.css";

const ruqaa = Aref_Ruqaa({
  subsets: ["arabic", "latin"],
  weight: ["400", "700"],
  variable: "--font-ruqaa",
  display: "swap",
});

const plex = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
  display: "swap",
});

export const metadata: Metadata = {
  title: `يا مال العز | ${SCHOOL_NAME}`,
  description: `يا مال العز نردّدها.. وجنودنا تجسّدها. من ${SCHOOL_NAME} إلى حماة الوطن: شارك برسالة أو بطاقة أو رسمة أو مقطع، وضع بصمة الوفاء لتضيء خريطة المملكة.`,
};

export const viewport: Viewport = {
  themeColor: "#06241b",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={`${ruqaa.variable} ${plex.variable}`}>
      <body className="antialiased">{children}</body>
    </html>
  );
}
