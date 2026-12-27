import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import "./globals.css";
import ServiceWorker from "@/components/ServiceWorker";

const inter = Inter({
    subsets: ["latin"],
    variable: "--font-inter",
});

const fraunces = Fraunces({
    subsets: ["latin"],
    variable: "--font-fraunces",
});

export const metadata: Metadata = {
    title: "AvicultPro — Gestion de ferme avicole",
    description:
        "Registre d'élevage, journal des recettes et dépenses, stocks et suivi sanitaire pour votre ferme avicole.",
    manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#1d4a38",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html lang="fr" className={`h-full ${inter.variable} ${fraunces.variable}`}>
            <body className="min-h-full">
                {children}
                <ServiceWorker />
            </body>
        </html>
    );
}
