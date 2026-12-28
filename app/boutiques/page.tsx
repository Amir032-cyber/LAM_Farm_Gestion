"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { urlShopMedia } from "@/lib/avatar";
import type { ArticleBoutique, Boutique } from "@/lib/types";

interface BoutiqueAvecStats extends Boutique {
    nb_articles: number;
    avg: number;
    avis: number;
}

/**
 * Annuaire public des boutiques — la « place de marché » AvicultPro.
 * Chaque carte mène à la vitrine du vendeur (/boutique?shop=…).
 */
export default function Boutiques() {
    const supabase = createClient();
    const [boutiques, setBoutiques] = useState<BoutiqueAvecStats[]>([]);
    const [chargement, setChargement] = useState(true);
    const [recherche, setRecherche] = useState("");

    useEffect(() => {
        (async () => {
            const { data: shops } = await supabase
                .from("shops")
                .select("*")
                .eq("status", "active")
                .order("created_at");
            const liste = (shops ?? []) as Boutique[];
            if (liste.length === 0) {
                setBoutiques([]);
                setChargement(false);
                return;
            }
            const ids = liste.map((b) => b.id);
            const [{ data: items }, notes] = await Promise.all([
                supabase
                    .from("shop_items")
                    .select("shop_id")
                    .in("shop_id", ids)
                    .eq("active", true),
                Promise.all(
                    ids.map((id) =>
                        supabase.rpc("shop_rating", { p_shop: id })
                    )
                ).then((rs) =>
                    rs.map((r) => (r as { data: unknown }).data)
                ),
            ]);
            const compte = new Map<string, number>();
            for (const it of items ?? [])
                compte.set(
                    it.shop_id,
                    (compte.get(it.shop_id) ?? 0) + 1
                );
            setBoutiques(
                liste.map((b, i) => {
                    const n = (notes[i] ?? { avg: 0, count: 0 }) as {
                        avg: number;
                        count: number;
                    };
                    return {
                        ...b,
                        nb_articles: compte.get(b.id) ?? 0,
                        avg: n.avg,
                        avis: n.count,
                    };
                })
            );
            setChargement(false);
        })();
    }, [supabase]);

    const filtrees = boutiques.filter(
        (b) =>
            !recherche ||
            b.name.toLowerCase().includes(recherche.toLowerCase()) ||
            (b.description ?? "")
                .toLowerCase()
                .includes(recherche.toLowerCase())
    );

    return (
        <div className="min-h-dvh bg-[#f7f3ec]">
            {/* En-tête */}
            <header className="bg-gradient-to-r from-green-800 via-green-700 to-emerald-600 px-4 pb-10 pt-8 text-white">
                <div className="mx-auto max-w-3xl">
                    <Link
                        href="/"
                        className="text-sm font-semibold text-green-100 hover:text-white"
                    >
                        ← AvicultPro
                    </Link>
                    <h1 className="mt-3 text-2xl font-bold">
                        🛒 Boutiques en ligne
                    </h1>
                    <p className="mt-1 text-sm text-green-100">
                        Découvrez les produits de nos fermes : œufs, volaille,
                        fumier et plus. Commandez en ligne, livraison ou
                        retrait.
                    </p>
                    <input
                        className="mt-4 w-full rounded-xl bg-white/15 px-4 py-2.5 text-sm text-white placeholder-green-100 backdrop-blur focus:bg-white/20 focus:outline-none"
                        placeholder="🔍 Rechercher une boutique ou un produit…"
                        value={recherche}
                        onChange={(e) => setRecherche(e.target.value)}
                    />
                </div>
            </header>

            <main className="mx-auto -mt-6 max-w-3xl px-4 pb-16">
                {chargement ? (
                    <p className="py-16 text-center text-slate-500">
                        Chargement des boutiques…
                    </p>
                ) : filtrees.length === 0 ? (
                    <div className="mt-6 rounded-2xl bg-white p-8 text-center ring-1 ring-[#ded9cf]">
                        <p className="text-4xl">🏪</p>
                        <p className="mt-2 font-bold text-green-900">
                            Aucune boutique pour le moment
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                            Revenez bientôt — de nouvelles fermes ouvrent leur
                            boutique chaque semaine.
                        </p>
                    </div>
                ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                        {filtrees.map((b) => {
                            const bannière = urlShopMedia(b.banner_path);
                            const logo = urlShopMedia(b.logo_path);
                            return (
                                <Link
                                    key={b.id}
                                    href={`/boutique?shop=${b.id}`}
                                    className="group overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-[#ded9cf] transition hover:shadow-lg"
                                >
                                    <div className="relative h-28 bg-gradient-to-br from-green-700 to-emerald-500">
                                        {bannière ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={bannière}
                                                alt=""
                                                className="h-full w-full object-cover"
                                            />
                                        ) : null}
                                        <div className="absolute -bottom-5 left-4">
                                            {logo ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={logo}
                                                    alt={b.name}
                                                    className="h-12 w-12 rounded-xl object-cover ring-2 ring-white"
                                                />
                                            ) : (
                                                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-xl font-bold text-green-800 ring-2 ring-white">
                                                    {b.name
                                                        .slice(0, 1)
                                                        .toUpperCase()}
                                                </span>
                                            )}
                                        </div>
                                        <span className="absolute right-3 top-3 rounded-full bg-black/40 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur">
                                            {b.status === "active"
                                                ? "● Ouverte"
                                                : "Fermée"}
                                        </span>
                                    </div>
                                    <div className="px-4 pb-4 pt-7">
                                        <h2 className="truncate font-bold text-green-900 group-hover:text-green-700">
                                            {b.name}
                                        </h2>
                                        {b.description && (
                                            <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                                                {b.description}
                                            </p>
                                        )}
                                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                                            <span className="font-semibold text-green-800">
                                                {b.nb_articles} article
                                                {b.nb_articles > 1 ? "s" : ""}
                                            </span>
                                            {b.avis > 0 && (
                                                <span className="text-amber-600">
                                                    ★ {b.avg.toFixed(1)} (
                                                    {b.avis})
                                                </span>
                                            )}
                                            {b.address && (
                                                <span className="truncate">
                                                    📍 {b.address}
                                                </span>
                                            )}
                                        </div>
                                        <p className="mt-3 text-xs font-bold text-green-700">
                                            Voir la boutique →
                                        </p>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
}
