"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, ImagePlus, Link2, MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { urlShopMedia } from "@/lib/avatar";
import type {
    ArticleBoutique,
    Boutique,
    CommandeBoutique,
    LigneCommande,
    ModePaiementCommande,
    StatutCommande,
} from "@/lib/types";

const STATUTS: { value: StatutCommande; label: string; suite: StatutCommande | null }[] = [
    { value: "nouvelle", label: "Nouvelle", suite: "confirmee" },
    { value: "confirmee", label: "Confirmée", suite: "preparee" },
    { value: "preparee", label: "Préparée", suite: "livree" },
    { value: "livree", label: "Livrée", suite: null },
    { value: "annulee", label: "Annulée", suite: null },
];

const LABEL_PAIEMENT: Record<ModePaiementCommande, string> = {
    especes: "Espèces",
    mobile_money: "Mobile Money",
    livraison: "À la livraison",
    virement: "Virement",
};

const CATEGORIES_SUGGEREES = [
    "Œufs",
    "Volailles",
    "Aliments",
    "Accessoires",
    "Fientes",
    "Autre",
];

export default function BoutiqueAdmin() {
    const { ferme, role } = useFerme();
    const supabase = createClient();
    const gere = role === "proprietaire" || role === "gestionnaire";

    const [shop, setShop] = useState<Boutique | null>(null);
    const [articles, setArticles] = useState<ArticleBoutique[]>([]);
    const [commandes, setCommandes] = useState<CommandeBoutique[]>([]);
    const [lignes, setLignes] = useState<Record<string, LigneCommande[]>>({});
    const [onglet, setOnglet] = useState<"articles" | "commandes" | "boutique">(
        "articles"
    );
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [chargement, setChargement] = useState(true);

    // Formulaire boutique
    const [form, setForm] = useState({
        name: "",
        description: "",
        phone: "",
        whatsapp: "",
        address: "",
        currency: "FCFA",
        status: "active" as "active" | "ferme",
    });

    // Formulaire article
    const [articleForm, setArticleForm] = useState({
        id: "" as string,
        name: "",
        description: "",
        price: "",
        unit_label: "unité",
        category: "",
        stock_qty: "",
        active: true,
        featured: false,
    });
    const [photoArticle, setPhotoArticle] = useState<File | null>(null);
    const photoRef = useRef<HTMLInputElement>(null);

    const charger = useCallback(async () => {
        if (!ferme) return;
        const { data: s } = await supabase
            .from("shops")
            .select("*")
            .eq("farm_id", ferme.id)
            .maybeSingle();
        const boutique = (s as Boutique | null) ?? null;
        setShop(boutique);
        if (boutique) {
            setForm({
                name: boutique.name,
                description: boutique.description ?? "",
                phone: boutique.phone ?? "",
                whatsapp: boutique.whatsapp ?? "",
                address: boutique.address ?? "",
                currency: boutique.currency ?? "FCFA",
                status: boutique.status,
            });
            const { data: arts } = await supabase
                .from("shop_items")
                .select("*")
                .eq("shop_id", boutique.id)
                .order("sort_order")
                .order("name");
            setArticles((arts ?? []) as ArticleBoutique[]);
        } else {
            setArticles([]);
        }
        const { data: cmds } = await supabase
            .from("shop_orders")
            .select("*")
            .eq("farm_id", ferme.id)
            .order("created_at", { ascending: false })
            .limit(50);
        const liste = (cmds ?? []) as CommandeBoutique[];
        setCommandes(liste);
        if (liste.length > 0) {
            const { data: ls } = await supabase
                .from("shop_order_items")
                .select("*")
                .in(
                    "order_id",
                    liste.map((c) => c.id)
                );
            const parCommande: Record<string, LigneCommande[]> = {};
            ((ls ?? []) as LigneCommande[]).forEach((l) => {
                (parCommande[l.order_id] ??= []).push(l);
            });
            setLignes(parCommande);
        } else {
            setLignes({});
        }
        setChargement(false);
    }, [ferme, supabase]);

    useEffect(() => {
        void charger();
    }, [charger]);

    // ---------- Boutique ----------
    async function enregistrerBoutique(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        const payload = {
            farm_id: ferme.id,
            name: form.name.trim(),
            description: form.description.trim() || null,
            phone: form.phone.trim() || null,
            whatsapp: form.whatsapp.trim() || null,
            address: form.address.trim() || null,
            currency: form.currency,
            status: form.status,
            updated_at: new Date().toISOString(),
        };
        const { error } = shop
            ? await supabase.from("shops").update(payload).eq("id", shop.id)
            : await supabase.from("shops").insert(payload);
        if (error) setErreur(error.message);
        else {
            setMsg("Boutique enregistrée.");
            await charger();
        }
    }

    /** Compresse une image à ≤ 1600 px en JPEG (évite les photos de 10 Mo+). */
    async function compresserImage(f: File): Promise<Blob> {
        try {
            const bitmap = await createImageBitmap(f);
            const echelle = Math.min(
                1,
                1600 / Math.max(bitmap.width, bitmap.height)
            );
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bitmap.width * echelle);
            canvas.height = Math.round(bitmap.height * echelle);
            const ctx = canvas.getContext("2d");
            if (!ctx) return f;
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            const blob = await new Promise<Blob | null>((res) =>
                canvas.toBlob(res, "image/jpeg", 0.85)
            );
            return blob ?? f;
        } catch {
            return f; // format non lisible (HEIC…) → fichier original
        }
    }

    async function envoyerImage(
        fichier: File,
        dossier: string
    ): Promise<string | null> {
        if (!ferme) return null;
        const blob = await compresserImage(fichier);
        const ext = blob === fichier ? (fichier.name.split(".").pop()?.toLowerCase() ?? "jpg") : "jpg";
        const path = `${ferme.id}/${dossier}/${Date.now()}.${ext}`;
        const { error } = await supabase.storage
            .from("shop-media")
            .upload(path, blob, {
                contentType: blob.type || "image/jpeg",
                upsert: true,
            });
        if (error) {
            setErreur(`Envoi de la photo impossible : ${error.message}`);
            return null;
        }
        return path;
    }

    // ---------- Articles ----------
    function nouvelArticle() {
        setArticleForm({
            id: "",
            name: "",
            description: "",
            price: "",
            unit_label: "unité",
            category: "",
            stock_qty: "",
            active: true,
            featured: false,
        });
        setPhotoArticle(null);
    }

    function editerArticle(a: ArticleBoutique) {
        setArticleForm({
            id: a.id,
            name: a.name,
            description: a.description ?? "",
            price: String(a.price),
            unit_label: a.unit_label,
            category: a.category ?? "",
            stock_qty: a.stock_qty === null ? "" : String(a.stock_qty),
            active: a.active,
            featured: a.featured ?? false,
        });
        setPhotoArticle(null);
    }

    async function enregistrerArticle(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme || !shop) return;
        setErreur(null);
        let image_path: string | null = null;
        const existant = articles.find((a) => a.id === articleForm.id);
        if (photoArticle) {
            image_path = await envoyerImage(photoArticle, "articles");
            if (!image_path) {
                setErreur("Envoi de la photo impossible.");
                return;
            }
        }
        const payload = {
            shop_id: shop.id,
            farm_id: ferme.id,
            name: articleForm.name.trim(),
            description: articleForm.description.trim() || null,
            price: Number(articleForm.price) || 0,
            unit_label: articleForm.unit_label.trim() || "unité",
            category: articleForm.category.trim() || null,
            stock_qty:
                articleForm.stock_qty.trim() === ""
                    ? null
                    : Number(articleForm.stock_qty),
            active: articleForm.active,
            featured: articleForm.featured,
            ...(image_path ? { image_path } : {}),
        };
        const { error } = articleForm.id
            ? await supabase
                  .from("shop_items")
                  .update(payload)
                  .eq("id", articleForm.id)
            : await supabase.from("shop_items").insert(payload);
        if (error) setErreur(error.message);
        else {
            setMsg("Article enregistré.");
            nouvelArticle();
            await charger();
        }
    }

    async function envoyerPhotoBoutique(
        fichier: File | undefined,
        champ: "logo_path" | "banner_path"
    ) {
        if (!fichier || !shop || !ferme) return;
        const path = await envoyerImage(fichier, "boutique");
        if (!path) {
            setErreur("Envoi de l'image impossible.");
            return;
        }
        const { error } = await supabase
            .from("shops")
            .update({ [champ]: path, updated_at: new Date().toISOString() })
            .eq("id", shop.id);
        if (error) setErreur(error.message);
        else await charger();
    }

    // ---------- Commandes ----------
    async function ajusterStockCommande(
        c: CommandeBoutique,
        sens: 1 | -1
    ) {
        // sens +1 : remettre le stock (annulation) ; -1 : re-décompter (réouverture)
        for (const l of lignes[c.id] ?? []) {
            if (!l.item_id) continue;
            const { data: it } = await supabase
                .from("shop_items")
                .select("id, stock_qty")
                .eq("id", l.item_id)
                .maybeSingle();
            if (!it || it.stock_qty === null) continue;
            const nouveau = Math.max(
                0,
                Number(it.stock_qty) + sens * Number(l.quantity)
            );
            await supabase
                .from("shop_items")
                .update({ stock_qty: nouveau })
                .eq("id", l.item_id);
        }
    }

    async function changerStatut(c: CommandeBoutique, statut: StatutCommande) {
        const { error } = await supabase
            .from("shop_orders")
            .update({ status: statut, updated_at: new Date().toISOString() })
            .eq("id", c.id);
        if (error) {
            setErreur(error.message);
            return;
        }
        // Le stock est décompté à la commande : on l'ajuste selon le statut.
        if (statut === "annulee" && c.status !== "annulee") {
            await ajusterStockCommande(c, 1);
        } else if (c.status === "annulee" && statut !== "annulee") {
            await ajusterStockCommande(c, -1);
        }
        await charger();
    }

    // ---------- Partage ----------
    const [lienCopie, setLienCopie] = useState(false);
    const lienBoutique =
        typeof window !== "undefined" && shop
            ? `${window.location.origin}/boutique?shop=${shop.id}`
            : "/boutique";

    async function copierLien() {
        try {
            await navigator.clipboard.writeText(lienBoutique);
            setLienCopie(true);
            setTimeout(() => setLienCopie(false), 2500);
        } catch {
            window.prompt("Copiez ce lien :", lienBoutique);
        }
    }

    function partagerWhatsApp() {
        const texte = encodeURIComponent(
            `Découvrez nos produits frais chez ${shop?.name ?? "nous"} : ${lienBoutique}`
        );
        window.open(
            `https://wa.me/?text=${texte}`,
            "_blank",
            "noopener"
        );
    }

    if (!ferme || chargement) return null;
    if (!gere) {
        return (
            <p className="carte p-4 text-center text-sm text-slate-600">
                Seul le propriétaire ou le gestionnaire peut gérer la boutique.
            </p>
        );
    }

    const formatPrix = (n: number) =>
        `${Math.round(n).toLocaleString("fr-FR")} ${shop?.currency ?? "FCFA"}`;

    // Statistiques rapides
    const commandesEnAttente = commandes.filter(
        (c) => c.status === "nouvelle" || c.status === "confirmee"
    ).length;
    const caMois = commandes
        .filter(
            (c) =>
                c.status !== "annulee" &&
                new Date(c.created_at).getMonth() === new Date().getMonth()
        )
        .reduce((s, c) => s + Number(c.total), 0);

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Boutique en ligne</h1>
                {shop?.status === "active" && (
                    <a
                        href="/boutique"
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-sm font-semibold text-green-700"
                    >
                        Voir <ExternalLink size={14} />
                    </a>
                )}
            </div>

            {/* Partage de la boutique */}
            {shop?.status === "active" && (
                <div className="rounded-2xl bg-gradient-to-r from-green-600 to-emerald-500 p-4 text-white">
                    <p className="text-xs font-semibold uppercase tracking-wide opacity-80">
                        Votre lien boutique
                    </p>
                    <p className="mt-1 truncate font-mono text-sm">{lienBoutique}</p>
                    <p className="mt-1 text-xs opacity-80">
                        Partagez ce lien avec vos clients (WhatsApp, SMS, Facebook…).
                    </p>
                    <div className="mt-3 flex gap-2">
                        <button
                            onClick={() => void copierLien()}
                            className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold backdrop-blur transition hover:bg-white/25"
                        >
                            <Link2 size={15} />
                            {lienCopie ? "Copié !" : "Copier le lien"}
                        </button>
                        <button
                            onClick={partagerWhatsApp}
                            className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold backdrop-blur transition hover:bg-white/25"
                        >
                            <MessageCircle size={15} />
                            Partager WhatsApp
                        </button>
                    </div>
                    <a
                        href="/boutiques"
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 block text-center text-[11px] text-green-100 underline"
                    >
                        Votre boutique dans l'annuaire public →
                    </a>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-xl bg-white/10 py-2">
                            <p className="text-lg font-bold">
                                {articles.filter((a) => a.active).length}
                            </p>
                            <p className="text-[10px] uppercase opacity-80">Articles</p>
                        </div>
                        <div className="rounded-xl bg-white/10 py-2">
                            <p className="text-lg font-bold">{commandesEnAttente}</p>
                            <p className="text-[10px] uppercase opacity-80">À traiter</p>
                        </div>
                        <div className="rounded-xl bg-white/10 py-2">
                            <p className="text-lg font-bold">
                                {formatPrix(caMois).replace(` ${shop?.currency ?? "FCFA"}`, "")}
                            </p>
                            <p className="text-[10px] uppercase opacity-80">CA du mois</p>
                        </div>
                    </div>
                </div>
            )}

            {/* Onglets */}
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                {(
                    [
                        ["articles", `Articles (${articles.length})`],
                        ["commandes", `Commandes (${commandes.filter((c) => c.status === "nouvelle").length} nouvelles)`],
                        ["boutique", "Réglages"],
                    ] as const
                ).map(([v, l]) => (
                    <button
                        key={v}
                        onClick={() => setOnglet(v)}
                        className={`flex-1 rounded-lg px-2 py-2 text-xs font-semibold ${
                            onglet === v
                                ? "bg-white text-green-800 shadow-sm"
                                : "text-slate-500"
                        }`}
                    >
                        {l}
                    </button>
                ))}
            </div>

            {msg && (
                <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                    {msg}
                </p>
            )}
            {erreur && (
                <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                    {erreur}
                </p>
            )}

            {/* ============ ARTICLES ============ */}
            {onglet === "articles" && (
                <>
                    {!shop ? (
                        <p className="carte p-4 text-center text-sm text-slate-600">
                            Créez d&apos;abord votre boutique dans l&apos;onglet
                            « Réglages ».
                        </p>
                    ) : (
                        <form
                            onSubmit={enregistrerArticle}
                            className="carte flex flex-col gap-3"
                        >
                            <h2 className="font-bold">
                                {articleForm.id
                                    ? "Modifier l'article"
                                    : "Nouvel article"}
                            </h2>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Nom *</span>
                                <input
                                    className="champ"
                                    required
                                    value={articleForm.name}
                                    onChange={(e) =>
                                        setArticleForm((f) => ({
                                            ...f,
                                            name: e.target.value,
                                        }))
                                    }
                                    placeholder="Ex : Plateau d'œufs (30)"
                                />
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">Prix *</span>
                                    <input
                                        className="champ"
                                        required
                                        type="number"
                                        min={0}
                                        inputMode="numeric"
                                        value={articleForm.price}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                price: e.target.value,
                                            }))
                                        }
                                        placeholder="2600"
                                    />
                                </label>
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">Unité</span>
                                    <input
                                        className="champ"
                                        value={articleForm.unit_label}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                unit_label: e.target.value,
                                            }))
                                        }
                                        placeholder="plateau"
                                    />
                                </label>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">Catégorie</span>
                                    <input
                                        className="champ"
                                        list="categories-boutique"
                                        value={articleForm.category}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                category: e.target.value,
                                            }))
                                        }
                                        placeholder="Œufs"
                                    />
                                    <datalist id="categories-boutique">
                                        {CATEGORIES_SUGGEREES.map((c) => (
                                            <option key={c} value={c} />
                                        ))}
                                    </datalist>
                                </label>
                                <label className="flex flex-col gap-1">
                                    <span className="etiquette">
                                        Stock (vide = illimité)
                                    </span>
                                    <input
                                        className="champ"
                                        type="number"
                                        min={0}
                                        inputMode="numeric"
                                        value={articleForm.stock_qty}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                stock_qty: e.target.value,
                                            }))
                                        }
                                        placeholder="Ex : 50"
                                    />
                                </label>
                            </div>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">
                                    Description (facultatif)
                                </span>
                                <input
                                    className="champ"
                                    value={articleForm.description}
                                    onChange={(e) =>
                                        setArticleForm((f) => ({
                                            ...f,
                                            description: e.target.value,
                                        }))
                                    }
                                />
                            </label>
                            <div className="flex items-center gap-3">
                                <input
                                    ref={photoRef}
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) =>
                                        setPhotoArticle(e.target.files?.[0] ?? null)
                                    }
                                />
                                <button
                                    type="button"
                                    onClick={() => photoRef.current?.click()}
                                    className="btn-secondaire flex items-center gap-2"
                                >
                                    <ImagePlus size={16} />
                                    {photoArticle
                                        ? photoArticle.name
                                        : "Photo"}
                                </button>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        checked={articleForm.active}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                active: e.target.checked,
                                            }))
                                        }
                                    />
                                    En vente
                                </label>
                                <label className="flex items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        checked={articleForm.featured}
                                        onChange={(e) =>
                                            setArticleForm((f) => ({
                                                ...f,
                                                featured: e.target.checked,
                                            }))
                                        }
                                    />
                                    ★ En vedette
                                </label>
                            </div>
                            <div className="flex gap-2">
                                <button type="submit" className="btn-primaire flex-1">
                                    {articleForm.id
                                        ? "Enregistrer"
                                        : "Ajouter"}
                                </button>
                                {articleForm.id && (
                                    <button
                                        type="button"
                                        onClick={nouvelArticle}
                                        className="btn-secondaire"
                                    >
                                        Annuler
                                    </button>
                                )}
                            </div>
                        </form>
                    )}

                    <div className="flex flex-col gap-2">
                        {articles.map((a) => (
                            <div
                                key={a.id}
                                className="carte flex items-center gap-3"
                            >
                                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-green-50">
                                    {urlShopMedia(a.image_path) ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={urlShopMedia(a.image_path)!}
                                            alt=""
                                            className="h-full w-full object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-full items-center justify-center text-lg">
                                            🥚
                                        </div>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-bold">
                                        {a.name}
                                        {!a.active && (
                                            <span className="ml-1 text-[10px] font-normal text-slate-400">
                                                (masqué)
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {formatPrix(a.price)} / {a.unit_label}
                                        {a.stock_qty !== null &&
                                            ` · stock ${a.stock_qty}`}
                                        {a.category && ` · ${a.category}`}
                                    </p>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1">
                                    <button
                                        onClick={() =>
                                            void supabase
                                                .from("shop_items")
                                                .update({
                                                    featured: !a.featured,
                                                })
                                                .eq("id", a.id)
                                                .then(() => charger())
                                        }
                                        title={a.featured ? "Retirer des vedettes" : "Mettre en vedette"}
                                        className={`text-lg leading-none ${a.featured ? "text-amber-500" : "text-slate-300 hover:text-amber-400"}`}
                                    >
                                        ★
                                    </button>
                                    <button
                                        onClick={() => editerArticle(a)}
                                        className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
                                    >
                                        Modifier
                                    </button>
                                </div>
                            </div>
                        ))}
                        {articles.length === 0 && shop && (
                            <p className="carte p-4 text-center text-sm text-slate-500">
                                Aucun article. Ajoutez votre premier produit
                                ci-dessus.
                            </p>
                        )}
                    </div>
                </>
            )}

            {/* ============ COMMANDES ============ */}
            {onglet === "commandes" && (
                <div className="flex flex-col gap-2">
                    {commandes.length === 0 && (
                        <p className="carte p-6 text-center text-sm text-slate-500">
                            Aucune commande pour le moment. Partagez le lien
                            /boutique avec vos clients.
                        </p>
                    )}
                    {commandes.map((c) => {
                        const st = STATUTS.find((s) => s.value === c.status);
                        return (
                            <div key={c.id} className="carte">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <p className="font-bold">
                                            {c.customer_name}
                                        </p>
                                        <p className="text-xs text-slate-500">
                                            📞 {c.phone} ·{" "}
                                            {new Date(
                                                c.created_at
                                            ).toLocaleDateString("fr-FR", {
                                                day: "numeric",
                                                month: "short",
                                                hour: "2-digit",
                                                minute: "2-digit",
                                            })}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <p className="font-bold text-green-800">
                                            {formatPrix(c.total)}
                                        </p>
                                        <p className="text-[10px] text-slate-400">
                                            {LABEL_PAIEMENT[c.payment_method]}
                                        </p>
                                        {c.rating ? (
                                            <p className="mt-0.5 text-xs text-amber-600">
                                                {"★".repeat(c.rating)}
                                                {"☆".repeat(5 - c.rating)}
                                            </p>
                                        ) : null}
                                    </div>
                                </div>
                                <ul className="mt-2 space-y-0.5 text-sm">
                                    {(lignes[c.id] ?? []).map((l) => (
                                        <li
                                            key={l.id}
                                            className="flex justify-between text-slate-600"
                                        >
                                            <span>
                                                {l.name} × {l.quantity}
                                            </span>
                                            <span>{formatPrix(l.line_total)}</span>
                                        </li>
                                    ))}
                                </ul>
                                {c.address && (
                                    <p className="mt-1 text-xs text-slate-500">
                                        📍 {c.address}
                                    </p>
                                )}
                                {c.note && (
                                    <p className="mt-1 text-xs italic text-slate-500">
                                        « {c.note} »
                                    </p>
                                )}
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <span
                                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                            c.status === "nouvelle"
                                                ? "bg-amber-100 text-amber-800"
                                                : c.status === "annulee"
                                                  ? "bg-red-100 text-red-700"
                                                  : c.status === "livree"
                                                    ? "bg-green-100 text-green-800"
                                                    : "bg-sky-100 text-sky-800"
                                        }`}
                                    >
                                        {st?.label ?? c.status}
                                    </span>
                                    {c.status === "annulee" ? (
                                        <button
                                            onClick={() =>
                                                changerStatut(c, "nouvelle")
                                            }
                                            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold"
                                        >
                                            Rouvrir
                                        </button>
                                    ) : st?.suite ? (
                                        <button
                                            onClick={() =>
                                                changerStatut(c, st.suite!)
                                            }
                                            className="rounded-lg bg-green-800 px-3 py-1.5 text-xs font-bold text-white"
                                        >
                                            → {STATUTS.find((s) => s.value === st.suite)?.label}
                                        </button>
                                    ) : null}
                                    {c.status !== "annulee" &&
                                        c.status !== "livree" && (
                                            <button
                                                onClick={() =>
                                                    changerStatut(c, "annulee")
                                                }
                                                className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700"
                                            >
                                                Annuler
                                            </button>
                                        )}
                                    <a
                                        href={`tel:${c.phone}`}
                                        className="ml-auto rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold"
                                    >
                                        Appeler
                                    </a>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* ============ RÉGLAGES BOUTIQUE ============ */}
            {onglet === "boutique" && (
                <form onSubmit={enregistrerBoutique} className="carte flex flex-col gap-3">
                    <h2 className="font-bold">
                        {shop ? "Réglages de la boutique" : "Créer ma boutique"}
                    </h2>
                    {!shop && (
                        <p className="text-xs text-slate-500">
                            Votre boutique aura une page publique sur
                            /boutique : vos clients pourront voir vos articles
                            et commander sans compte.
                        </p>
                    )}
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Nom de la boutique *</span>
                        <input
                            className="champ"
                            required
                            value={form.name}
                            onChange={(e) =>
                                setForm((f) => ({ ...f, name: e.target.value }))
                            }
                            placeholder="Ex : Aira Aviculture"
                        />
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Description</span>
                        <textarea
                            className="champ min-h-16"
                            value={form.description}
                            onChange={(e) =>
                                setForm((f) => ({
                                    ...f,
                                    description: e.target.value,
                                }))
                            }
                        />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Téléphone</span>
                            <input
                                className="champ"
                                inputMode="tel"
                                value={form.phone}
                                onChange={(e) =>
                                    setForm((f) => ({ ...f, phone: e.target.value }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">WhatsApp</span>
                            <input
                                className="champ"
                                inputMode="tel"
                                value={form.whatsapp}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        whatsapp: e.target.value,
                                    }))
                                }
                                placeholder="Ex : 22670000000"
                            />
                        </label>
                    </div>
                    <label className="flex flex-col gap-1">
                        <span className="etiquette">Adresse / lieu</span>
                        <input
                            className="champ"
                            value={form.address}
                            onChange={(e) =>
                                setForm((f) => ({ ...f, address: e.target.value }))
                            }
                        />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Devise</span>
                            <select
                                className="champ"
                                value={form.currency}
                                onChange={(e) =>
                                    setForm((f) => ({
                                        ...f,
                                        currency: e.target.value,
                                    }))
                                }
                            >
                                <option value="FCFA">FCFA</option>
                                <option value="GNF">GNF</option>
                                <option value="EUR">EUR</option>
                                <option value="XAF">XAF</option>
                            </select>
                        </label>
                        {shop && (
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Statut</span>
                                <select
                                    className="champ"
                                    value={form.status}
                                    onChange={(e) =>
                                        setForm((f) => ({
                                            ...f,
                                            status: e.target
                                                .value as "active" | "ferme",
                                        }))
                                    }
                                >
                                    <option value="active">Ouverte</option>
                                    <option value="ferme">Fermée</option>
                                </select>
                            </label>
                        )}
                    </div>
                    <button type="submit" className="btn-primaire">
                        {shop ? "Enregistrer" : "Créer la boutique"}
                    </button>

                    {shop && (
                        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3">
                            <p className="etiquette">Logo et bannière</p>
                            <div className="flex gap-3">
                                <div className="flex-1">
                                    <p className="mb-1 text-xs text-slate-500">
                                        Logo
                                    </p>
                                    <div className="flex items-center gap-2">
                                        {urlShopMedia(shop.logo_path) && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={urlShopMedia(shop.logo_path)!}
                                                alt=""
                                                className="h-10 w-10 rounded-lg object-cover"
                                            />
                                        )}
                                        <input
                                            type="file"
                                            accept="image/*"
                                            className="text-xs"
                                            onChange={(e) =>
                                                void envoyerPhotoBoutique(
                                                    e.target.files?.[0],
                                                    "logo_path"
                                                )
                                            }
                                        />
                                    </div>
                                </div>
                                <div className="flex-1">
                                    <p className="mb-1 text-xs text-slate-500">
                                        Bannière
                                    </p>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="text-xs"
                                        onChange={(e) =>
                                            void envoyerPhotoBoutique(
                                                e.target.files?.[0],
                                                "banner_path"
                                            )
                                        }
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </form>
            )}
        </div>
    );
}
