import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Providers } from "@/components/providers";
import type { Locale } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DasoFlow", template: "%s · DasoFlow" },
  description: "DasoFlow — From ideas to execution. A Dasolabs product.",
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = { themeColor: "#202037" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme = jar.get("df_theme")?.value === "dark" ? "dark" : "light";
  const expert = jar.get("df_mode")?.value === "expert";
  const locale: Locale = jar.get("df_locale")?.value === "en" ? "en" : "fr";
  const size = jar.get("df_size")?.value === "large" ? "large" : "standard";
  return (
    <html lang={locale} className={theme === "dark" ? "dark" : ""} data-size={size} suppressHydrationWarning>
      <body>
        <Providers locale={locale} theme={theme} expert={expert} size={size}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
