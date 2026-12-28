"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { urlShopMedia } from "@/lib/avatar";
import type { ArticleBoutique, Boutique } from "@/lib/types";

interface LignePanier {
    item_id: string;
    quantity: number;
}

const LABELS_STATUT: Record<string, string> = {
    nouvelle: "Nouvelle",
    confirmee: "Confirmée",
    preparee: "En préparation",
    livree: "Livrée",
    annulee: "Annulée",
};

interface CommandeSuivie {
    id: string;
    status: string;
    total: number;
    created_at: string;
    items: { name: string; quantity: number }[];
}

const LABELS_PAIEMENT: Record<string, string> = {
    especes: "Espèces à la livraison",
    mobile_money: "Mobile Money",
    livraison: "Paiement à la livraison",
    virement: "Virement bancaire",
};

function clePanier(shopId: string) {
    return `panier_boutique_${shopId}`;
}

export default function BoutiquePublique() {
    const supabase = createClient();
    const [boutiques, setBoutiques] = useState<Boutique[]>([]);
    const [shop, setShop] = useState<Boutique | null>(null);
    const [articles, setArticles] = useState<ArticleBoutique[]>([]);
    const [categorie, setCategorie] = useState<string | null>(null);
    const [panier, setPanier] = useState<LignePanier[]>([]);
    const [ouvert, setOuvert] = useState(false);
    const [commande, setCommande] = useState<{
        name: string;
        phone: string;
        address: string;
        note: string;
        method: string;
    }>({ name: "", phone: "", address: "", note: "", method: "livraison" });
    const [envoi, setEnvoi] = useState(false);
    const [erreur, setErreur] = useState<string | null>(null);
    const [confirmee, setConfirmee] = useState<{ id: string; total: number } | null>(
        null
    );
    const [chargement, setChargement] = useState(true);
    const [recherche, setRecherche] = useState("");
    const [suiviTel, setSuiviTel] = useState("");
    const [suivis, setSuivis] = useState<CommandeSuivie[] | null>(null);
    const [suiviEnCours, setSuiviEnCours] = useState(false);

    // Titre de l'onglet = nom de la boutique (pratique quand le lien est partagé)
    useEffect(() => {
        if (shop) document.title = `${shop.name} — Boutique`;
    }, [shop]);

    // ---------- Chargement ----------
    useEffect(() => {
        (async () => {
            const { data: shops } = await supabase
                .from("shops")
                .select("*")
                .eq("status", "active")
                .order("created_at");
            const liste = (shops ?? []) as Boutique[];
            setBoutiques(liste);
            if (liste.length > 0) setShop(liste[0]);
            setChargement(false);
        })();
    }, [supabase]);

    useEffect(() => {
        if (!shop) return;
        setPanier(
            JSON.parse(localStorage.getItem(clePanier(shop.id)) ?? "[]")
        );
        (async () => {
            const { data } = await supabase
                .from("shop_items")
                .select("*")
                .eq("shop_id", shop.id)
                .eq("active", true)
                .order("sort_order")
                .order("name");
            setArticles((data ?? []) as ArticleBoutique[]);
        })();
    }, [shop, supabase]);

    const persister = useCallback(
        (lignes: LignePanier[]) => {
            if (!shop) return;
            localStorage.setItem(clePanier(shop.id), JSON.stringify(lignes));
        },
        [shop]
    );

    // ---------- Panier ----------
    const ajouter = (id: string) => {
        setPanier((p) => {
            const n = p.some((l) => l.item_id === id)
                ? p.map((l) =>
                      l.item_id === id ? { ...l, quantity: l.quantity + 1 } : l
                  )
                : [...p, { item_id: id, quantity: 1 }];
            persister(n);
            return n;
        });
    };

    const ajuster = (id: string, delta: number) => {
        setPanier((p) => {
            const n = p
                .map((l) =>
                    l.item_id === id
                        ? { ...l, quantity: l.quantity + delta }
                        : l
                )
                .filter((l) => l.quantity > 0);
            persister(n);
            return n;
        });
    };

    const categories = useMemo(
        () =>
            [...new Set(articles.map((a) => a.category).filter(Boolean))] as string[],
        [articles]
    );
    const articlesFiltres = articles.filter((a) => {
        if (categorie && a.category !== categorie) return false;
        if (recherche) {
            const q = recherche.toLowerCase();
            return (
                a.name.toLowerCase().includes(q) ||
                (a.description ?? "").toLowerCase().includes(q)
            );
        }
        return true;
    });

    async function suivreCommandes() {
        if (!shop || suiviTel.replace(/\D/g, "").length < 8) return;
        setSuiviEnCours(true);
        const { data, error } = await supabase.rpc("track_shop_order", {
            p_shop: shop.id,
            p_phone: suiviTel,
        });
        setSuiviEnCours(false);
        if (!error) setSuivis((data as CommandeSuivie[]) ?? []);
    }

    function lienWhatsAppCommande() {
        if (!shop?.whatsapp || !confirmee) return null;
        const tel = shop.whatsapp.replace(/\D/g, "");
        const msg = encodeURIComponent(
            `Bonjour ${shop.name}, je viens de passer commande sur votre boutique en ligne (n° ${confirmee.id.slice(0, 8).toUpperCase()}) pour ${formatPrix(confirmee.total)}. Voici mon nom : ${commande.name}. Pouvez-vous me confirmer ?`
        );
        return `https://wa.me/${tel}?text=${msg}`;
    }

    const lignesPanier = panier
        .map((l) => ({
            ...l,
            article: articles.find((a) => a.id === l.item_id),
        }))
        .filter((l) => l.article);
    const total = lignesPanier.reduce(
        (s, l) => s + l.article!.price * l.quantity,
        0
    );
    const nbArticles = panier.reduce((s, l) => s + l.quantity, 0);

    // ---------- Commande ----------
    async function valider() {
        if (!shop || lignesPanier.length === 0) return;
        setErreur(null);
        setEnvoi(true);
        try {
            const { data, error } = await supabase.rpc("place_shop_order", {
                p_shop: shop.id,
                p_name: commande.name,
                p_phone: commande.phone,
                p_address: commande.address,
                p_note: commande.note,
                p_method: commande.method,
                p_items: lignesPanier.map((l) => ({
                    item_id: l.item_id,
                    quantity: l.quantity,
                })),
            });
            if (error) throw error;
            const res = data as { order_id?: string; total?: number } | null;
            setConfirmee({
                id: res?.order_id ?? "",
                total: Number(res?.total ?? total),
            });
            setPanier([]);
            persister([]);
            setOuvert(false);
        } catch (e) {
            setErreur(
                e instanceof Error
                    ? e.message
                    : "La commande n'a pas pu être envoyée. Réessayez."
            );
        } finally {
            setEnvoi(false);
        }
    }

    const formatPrix = (n: number) =>
        `${Math.round(n).toLocaleString("fr-FR")} ${shop?.currency ?? "FCFA"}`;

    // ---------- Rendu ----------
    if (chargement) {
        return (
            <div className="flex min-h-dvh items-center justify-center bg-[#f7f3ec]">
                <p className="text-slate-500">Chargement de la boutique…</p>
            </div>
        );
    }

    if (!shop) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#f7f3ec] p-6 text-center">
                <h1 className="text-xl font-bold text-green-900">
                    Boutique indisponible
                </h1>
                <p className="text-sm text-slate-500">
                    Aucune boutique n&apos;est ouverte pour le moment. Revenez
                    bientôt.
                </p>
            </div>
        );
    }

    if (confirmee) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[#f7f3ec] p-6 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-3xl">
                    ✓
                </span>
                <h1 className="text-xl font-bold text-green-900">
                    Commande envoyée !
                </h1>
                <p className="max-w-sm text-sm text-slate-600">
                    Merci {commande.name || ""}. Votre commande de{" "}
                    <b>{formatPrix(confirmee.total)}</b>
                    {confirmee.id && (
                        <>
                            {" "}
                            (n° {confirmee.id.slice(0, 8).toUpperCase()})
                        </>
                    )}{" "}
                    a été transmise à {shop.name}. Le propriétaire vous
                    contactera pour confirmer et organiser la livraison.
                </p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <button
                        onClick={() => setConfirmee(null)}
                        className="btn-primaire"
                    >
                        Continuer mes achats
                    </button>
                    {lienWhatsAppCommande() && (
                        <a
                            href={lienWhatsAppCommande()!}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondaire flex items-center justify-center gap-2"
                        >
                            Confirmer sur WhatsApp
                        </a>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-dvh bg-[#f7f3ec] pb-28">
            {/* En-tête boutique */}
            <header className="bg-green-900 text-white">
                {shop.banner_path && urlShopMedia(shop.banner_path) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={urlShopMedia(shop.banner_path)!}
                        alt=""
                        className="h-32 w-full object-cover"
                    />
                )}
                <div className="px-4 pb-4 pt-3">
                    <div className="flex items-center gap-3">
                        {shop.logo_path && urlShopMedia(shop.logo_path) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={urlShopMedia(shop.logo_path)!}
                                alt={shop.name}
                                className="h-12 w-12 rounded-xl object-cover"
                            />
                        ) : (
                            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 text-xl font-bold">
                                {shop.name.slice(0, 1).toUpperCase()}
                            </span>
                        )}
                        <div className="min-w-0 flex-1">
                            <h1 className="truncate text-lg font-bold">
                                {shop.name}
                            </h1>
                            {shop.address && (
                                <p className="truncate text-xs text-green-200">
                                    📍 {shop.address}
                                </p>
                            )}
                        </div>
                    </div>
                    {shop.description && (
                        <p className="mt-2 text-sm text-green-100">
                            {shop.description}
                        </p>
                    )}
                    <div className="mt-2 flex gap-2 text-xs">
                        {shop.phone && (
                            <a
                                href={`tel:${shop.phone}`}
                                className="rounded-full bg-white/15 px-3 py-1.5 font-semibold"
                            >
                                📞 {shop.phone}
                            </a>
                        )}
                        {shop.whatsapp && (
                            <a
                                href={`https://wa.me/${shop.whatsapp.replace(/\D/g, "")}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded-full bg-emerald-500/80 px-3 py-1.5 font-semibold"
                            >
                                WhatsApp
                            </a>
                        )}
                    </div>
                </div>
            </header>

            {boutiques.length > 1 && (
                <div className="flex gap-2 overflow-x-auto px-4 pt-3">
                    {boutiques.map((b) => (
                        <button
                            key={b.id}
                            onClick={() => setShop(b)}
                            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                                b.id === shop.id
                                    ? "bg-green-800 text-white"
                                    : "bg-white text-slate-600 ring-1 ring-slate-200"
                            }`}
                        >
                            {b.name}
                        </button>
                    ))}
                </div>
            )}

            {/* Filtres catégories */}
            {categories.length > 1 && (
                <div className="flex gap-2 overflow-x-auto px-4 pt-3">
                    <button
                        onClick={() => setCategorie(null)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                            categorie === null
                                ? "bg-green-800 text-white"
                                : "bg-white text-slate-600 ring-1 ring-slate-200"
                        }`}
                    >
                        Tout
                    </button>
                    {categories.map((c) => (
                        <button
                            key={c}
                            onClick={() => setCategorie(c)}
                            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                                categorie === c
                                    ? "bg-green-800 text-white"
                                    : "bg-white text-slate-600 ring-1 ring-slate-200"
                            }`}
                        >
                            {c}
                        </button>
                    ))}
                </div>
            )}

            {/* Recherche */}
            <div className="px-4 pt-3">
                <input
                    className="champ"
                    placeholder="🔍 Rechercher un article…"
                    value={recherche}
                    onChange={(e) => setRecherche(e.target.value)}
                />
            </div>

            {/* Grille produits */}
            <main className="grid grid-cols-2 gap-3 px-4 pt-3 sm:grid-cols-3">
                {articlesFiltres.map((a) => {
                    const img = urlShopMedia(a.image_path);
                    const dansPanier = panier.find((l) => l.item_id === a.id);
                    const rupture =
                        a.stock_qty !== null && a.stock_qty <= 0;
                    return (
                        <article
                            key={a.id}
                            className="flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-[#ded9cf]"
                        >
                            <div className="relative h-32 bg-green-50">
                                {img ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={img}
                                        alt={a.name}
                                        className="h-full w-full object-cover"
                                    />
                                ) : (
                                    <div className="flex h-full items-center justify-center text-3xl">
                                        🥚
                                    </div>
                                )}
                                {a.category && (
                                    <span className="absolute left-2 top-2 rounded-full bg-green-900/80 px-2 py-0.5 text-[10px] font-bold text-white">
                                        {a.category}
                                    </span>
                                )}
                                {rupture && (
                                    <span className="absolute inset-0 flex items-center justify-center bg-white/70 text-xs font-bold text-red-700">
                                        Rupture de stock
                                    </span>
                                )}
                            </div>
                            <div className="flex flex-1 flex-col gap-1 p-3">
                                <h2 className="text-sm font-bold leading-tight">
                                    {a.name}
                                </h2>
                                {a.description && (
                                    <p className="line-clamp-2 text-[11px] text-slate-500">
                                        {a.description}
                                    </p>
                                )}
                                <div className="mt-auto flex items-end justify-between pt-1">
                                    <div>
                                        <p className="text-sm font-bold text-green-800">
                                            {formatPrix(a.price)}
                                        </p>
                                        <p className="text-[10px] text-slate-400">
                                            / {a.unit_label}
                                            {a.stock_qty !== null &&
                                                ` · ${a.stock_qty} en stock`}
                                        </p>
                                    </div>
                                    {dansPanier ? (
                                        <div className="flex items-center gap-1">
                                            <button
                                                onClick={() =>
                                                    ajuster(a.id, -1)
                                                }
                                                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-lg font-bold"
                                            >
                                                −
                                            </button>
                                            <span className="w-6 text-center text-sm font-bold">
                                                {dansPanier.quantity}
                                            </span>
                                            <button
                                                onClick={() => ajouter(a.id)}
                                                className="flex h-8 w-8 items-center justify-center rounded-full bg-green-800 text-lg font-bold text-white"
                                            >
                                                +
                                            </button>
                                        </div>
                                    ) : (
                                        <button
                                            onClick={() => ajouter(a.id)}
                                            disabled={rupture}
                                            className="btn-primaire min-h-9! rounded-full px-4! text-xs!"
                                        >
                                            + Panier
                                        </button>
                                    )}
                                </div>
                            </div>
                        </article>
                    );
                })}
                {articlesFiltres.length === 0 && (
                    <p className="col-span-full py-10 text-center text-sm text-slate-500">
                        Aucun article en vente pour le moment.
                    </p>
                )}
            </main>

            {/* Barre panier */}
            {nbArticles > 0 && (
                <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#ded9cf] bg-white p-3">
                    <button
                        onClick={() => setOuvert(true)}
                        className="btn-primaire flex w-full items-center justify-between"
                    >
                        <span>
                            🛒 {nbArticles} article{nbArticles > 1 ? "s" : ""}
                        </span>
                        <span>{formatPrix(total)}</span>
                    </button>
                </div>
            )}

            {/* Panneau commande */}
            {ouvert && (
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center">
                    <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl">
                        <div className="mb-3 flex items-center justify-between">
                            <h2 className="text-lg font-bold">Votre commande</h2>
                            <button
                                onClick={() => setOuvert(false)}
                                className="rounded-lg p-1 text-slate-500"
                            >
                                ✕
                            </button>
                        </div>
                        <ul className="mb-3 flex flex-col gap-2">
                            {lignesPanier.map((l) => (
                                <li
                                    key={l.item_id}
                                    className="flex items-center justify-between text-sm"
                                >
                                    <span>
                                        <b>{l.article!.name}</b> × {l.quantity}
                                    </span>
                                    <span className="flex items-center gap-2">
                                        <b className="text-green-800">
                                            {formatPrix(
                                                l.article!.price * l.quantity
                                            )}
                                        </b>
                                        <button
                                            onClick={() =>
                                                ajuster(l.item_id, -1)
                                            }
                                            className="text-xs text-red-600"
                                        >
                                            retirer
                                        </button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <p className="mb-3 border-t border-slate-100 pt-2 text-right font-bold">
                            Total : {formatPrix(total)}
                        </p>
                        <div className="flex flex-col gap-3">
                            <input
                                className="champ"
                                placeholder="Votre nom *"
                                value={commande.name}
                                onChange={(e) =>
                                    setCommande((c) => ({
                                        ...c,
                                        name: e.target.value,
                                    }))
                                }
                            />
                            <input
                                className="champ"
                                placeholder="Téléphone *"
                                inputMode="tel"
                                value={commande.phone}
                                onChange={(e) =>
                                    setCommande((c) => ({
                                        ...c,
                                        phone: e.target.value,
                                    }))
                                }
                            />
                            <input
                                className="champ"
                                placeholder="Adresse de livraison"
                                value={commande.address}
                                onChange={(e) =>
                                    setCommande((c) => ({
                                        ...c,
                                        address: e.target.value,
                                    }))
                                }
                            />
                            <select
                                className="champ"
                                value={commande.method}
                                onChange={(e) =>
                                    setCommande((c) => ({
                                        ...c,
                                        method: e.target.value,
                                    }))
                                }
                            >
                                {Object.entries(LABELS_PAIEMENT).map(
                                    ([v, l]) => (
                                        <option key={v} value={v}>
                                            {l}
                                        </option>
                                    )
                                )}
                            </select>
                            <textarea
                                className="champ min-h-16"
                                placeholder="Note (quantité, taille, instructions…)"
                                value={commande.note}
                                onChange={(e) =>
                                    setCommande((c) => ({
                                        ...c,
                                        note: e.target.value,
                                    }))
                                }
                            />
                            {erreur && (
                                <p className="rounded-xl bg-red-50 p-2 text-sm font-medium text-red-700">
                                    {erreur}
                                </p>
                            )}
                            <button
                                onClick={valider}
                                disabled={
                                    envoi ||
                                    commande.name.trim().length < 2 ||
                                    commande.phone.trim().length < 8
                                }
                                className="btn-primaire w-full"
                            >
                                {envoi
                                    ? "Envoi…"
                                    : `Confirmer la commande — ${formatPrix(total)}`}
                            </button>
                            <p className="text-center text-[11px] text-slate-400">
                                Le propriétaire vous contactera pour confirmer.
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Suivi de commande */}
            <section className="mx-4 mt-6 rounded-2xl bg-white p-4 ring-1 ring-[#ded9cf]">
                <h2 className="mb-1 text-sm font-bold">Suivre ma commande</h2>
                <p className="mb-2 text-xs text-slate-500">
                    Entrez le numéro de téléphone utilisé à la commande.
                </p>
                <div className="flex gap-2">
                    <input
                        className="champ min-h-10!"
                        placeholder="Téléphone"
                        inputMode="tel"
                        value={suiviTel}
                        onChange={(e) => setSuiviTel(e.target.value)}
                    />
                    <button
                        onClick={() => void suivreCommandes()}
                        disabled={suiviEnCours}
                        className="btn-secondaire min-h-10! shrink-0 px-4!"
                    >
                        {suiviEnCours ? "…" : "Voir"}
                    </button>
                </div>
                {suivis !== null && (
                    <div className="mt-3 flex flex-col gap-2">
                        {suivis.length === 0 && (
                            <p className="text-xs text-slate-500">
                                Aucune commande trouvée pour ce numéro.
                            </p>
                        )}
                        {suivis.map((c) => (
                            <div
                                key={c.id}
                                className="rounded-xl border border-slate-100 p-3 text-sm"
                            >
                                <div className="flex items-center justify-between">
                                    <span className="font-semibold">
                                        {LABELS_STATUT[c.status] ?? c.status}
                                    </span>
                                    <span className="text-xs text-slate-500">
                                        {new Date(
                                            c.created_at
                                        ).toLocaleDateString("fr-FR", {
                                            day: "numeric",
                                            month: "short",
                                        })}{" "}
                                        · {formatPrix(c.total)}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-500">
                                    {c.items
                                        .map(
                                            (i) =>
                                                `${i.name} × ${i.quantity}`
                                        )
                                        .join(" · ")}
                                </p>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}
