import type { Metadata, Viewport } from "next";
import "./globals.css";
import ServiceWorker from "@/components/ServiceWorker";

export const metadata: Metadata = {
    title: "AvicultPro — Gestion de ferme avicole",
    description:
        "Registre d'élevage, journal des recettes et dépenses, stocks et suivi sanitaire pour votre ferme avicole.",
    manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#166534",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html lang="fr" className="h-full">
            <body className="min-h-full">
                {children}
                <ServiceWorker />
            </body>
        </html>
    );
}
