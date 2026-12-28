"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useFerme } from "@/lib/ferme";
import { formatDate } from "@/lib/calculs";
import { urlAvatar } from "@/lib/avatar";
import SignaturePad from "@/components/SignaturePad";
import { envoyerOuFile } from "@/lib/horsligne/db";
import { miroirLire } from "@/lib/horsligne/miroir";
import type { Membre, ProduitVente, RoleMembre } from "@/lib/types";

const ROLES: { value: RoleMembre; label: string }[] = [
    { value: "gestionnaire", label: "Gestionnaire" },
    { value: "veterinaire", label: "Vétérinaire" },
    { value: "comptable", label: "Comptable" },
    { value: "ouvrier", label: "Ouvrier" },
];

export default function Parametres() {
    const { ferme, role, membres, annuaire, user, avatarUrl, recharger } = useFerme();
    const supabase = createClient();
    const [identite, setIdentite] = useState({ display_name: "", fonction: "" });
    const [avatarPath, setAvatarPath] = useState<string | null>(null);
    const [photoV, setPhotoV] = useState(0);
    const [photoEnvoi, setPhotoEnvoi] = useState(false);
    const photoRef = useRef<HTMLInputElement>(null);
    const [identiteMsg, setIdentiteMsg] = useState<string | null>(null);
    const [invitation, setInvitation] = useState({ email: "", role: "ouvrier" as RoleMembre });
    const [msg, setMsg] = useState<string | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    const [audit, setAudit] = useState<
        { id: number; tool: string; status: string; created_at: string }[]
    >([]);
    const [produits, setProduits] = useState<ProduitVente[]>([]);
    const [produitForm, setProduitForm] = useState({
        label: "",
        unit_label: "unité",
        kind: "autre" as ProduitVente["kind"],
        default_price: "",
    });
    const [prixBrouillon, setPrixBrouillon] = useState<Record<string, string>>({});
    const [entreprise, setEntreprise] = useState({
        phone: "",
        address: "",
        rc_number: "",
    });
    const [signature, setSignature] = useState<string | null>(null);

    const estProprio = role === "proprietaire";
    const estGestionnaire = role === "gestionnaire";
    const gereProduits = estProprio || estGestionnaire;

    const chargerProduits = useCallback(async () => {
        if (!ferme) return;
        if (!navigator.onLine) {
            // Hors-ligne : produits depuis le miroir local.
            const rows = await miroirLire<ProduitVente>(
                "products",
                ferme.id
            );
            setProduits(
                rows.sort(
                    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
                )
            );
            return;
        }
        const { data } = await supabase
            .from("products")
            .select("*")
            .eq("farm_id", ferme.id)
            .order("sort_order");
        setProduits((data as ProduitVente[]) ?? []);
    }, [ferme, supabase]);

    useEffect(() => {
        void chargerProduits();
    }, [chargerProduits]);

    async function ajouterProduit(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme || !produitForm.label.trim()) return;
        const slug =
            produitForm.label
                .toLowerCase()
                .normalize("NFD")
                .replace(/[̀-ͯ]/g, "")
                .replace(/[^a-z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "")
                .slice(0, 50) || "produit";
        const {
            data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user ?? null;
        if (!user) {
            setErreur("Session expirée, reconnectez-vous.");
            return;
        }
        const champs = {
            slug: `${slug}_${Date.now().toString(36)}`,
            label: produitForm.label.trim(),
            unit_label: produitForm.unit_label.trim() || "unité",
            kind: produitForm.kind,
            default_price: Number(produitForm.default_price) || 0,
            sort_order: produits.length + 1,
        };
        const r = await envoyerOuFile({
            userId: user.id,
            farmId: ferme.id,
            type: "product_upsert",
            payload: champs,
            enLigne: () => supabase.from("products").insert({
                farm_id: ferme.id,
                ...champs,
            }),
        });
        if (r.statut === "erreur") setErreur(r.erreur ?? "Erreur");
        else {
            setProduitForm({
                label: "",
                unit_label: "unité",
                kind: "autre",
                default_price: "",
            });
            void chargerProduits();
        }
    }

    async function majPrix(p: ProduitVente) {
        const v = prixBrouillon[p.slug];
        if (v === undefined) return;
        const prix = Number(v);
        if (!Number.isFinite(prix) || prix < 0) return;
        const {
            data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user;
        if (!user) return;
        await envoyerOuFile({
            userId: user.id,
            farmId: p.farm_id,
            type: "product_upsert",
            payload: { id: p.id, default_price: prix },
            enLigne: () =>
                supabase
                    .from("products")
                    .update({ default_price: prix })
                    .eq("id", p.id),
        });
        void chargerProduits();
    }

    async function basculerActif(p: ProduitVente) {
        const {
            data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user;
        if (!user) return;
        await envoyerOuFile({
            userId: user.id,
            farmId: p.farm_id,
            type: "product_upsert",
            payload: { id: p.id, active: !p.active },
            enLigne: () =>
                supabase
                    .from("products")
                    .update({ active: !p.active })
                    .eq("id", p.id),
        });
        void chargerProduits();
    }

    async function supprimerProduit(p: ProduitVente) {
        await supabase.from("products").delete().eq("id", p.id);
        void chargerProduits();
    }

    useEffect(() => {
        if (!ferme) return;
        setEntreprise({
            phone: ferme.phone ?? "",
            address: ferme.address ?? "",
            rc_number: ferme.rc_number ?? "",
        });
        if (ferme.signature_path) {
            void supabase.storage
                .from("signatures")
                .createSignedUrl(ferme.signature_path, 3600)
                .then(({ data }) => setSignature(data?.signedUrl ?? null));
        }
    }, [ferme, supabase]);

    async function enregistrerEntreprise(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        let signaturePath = ferme.signature_path ?? null;
        if (signature?.startsWith("data:image/")) {
            const blob = await (await fetch(signature)).blob();
            const chemin = `${ferme.id}/signature.png`;
            const { error: upErr } = await supabase.storage
                .from("signatures")
                .upload(chemin, blob, {
                    contentType: "image/png",
                    upsert: true,
                });
            if (upErr) {
                setErreur(upErr.message);
                return;
            }
            signaturePath = chemin;
            // Affiche l'aperçu local au lieu de recharger l'URL signée
            setSignature(signature);
        }
        const { error } = await supabase
            .from("farms")
            .update({
                phone: entreprise.phone.trim() || null,
                address: entreprise.address.trim() || null,
                rc_number: entreprise.rc_number.trim() || null,
                signature_path: signaturePath,
            })
            .eq("id", ferme.id);
        if (error) setErreur(error.message);
        else {
            setMsg("Coordonnées et signature enregistrées.");
            await recharger();
        }
    }

    const chargerAudit = useCallback(async () => {
        if (!ferme || !estProprio) return;
        const { data } = await supabase
            .from("ai_audit_logs")
            .select("id, tool, status, created_at")
            .eq("farm_id", ferme.id)
            .order("created_at", { ascending: false })
            .limit(20);
        setAudit((data as typeof audit) ?? []);
    }, [ferme, supabase, estProprio]);

    useEffect(() => {
        void chargerAudit();
    }, [chargerAudit]);

    useEffect(() => {
        if (!ferme || !user) return;
        supabase
            .from("member_names")
            .select("display_name, fonction, avatar_path")
            .eq("farm_id", ferme.id)
            .eq("user_id", user.id)
            .maybeSingle()
            .then(({ data }) => {
                if (data) {
                    setIdentite({
                        display_name: data.display_name ?? "",
                        fonction: data.fonction ?? "",
                    });
                    setAvatarPath(data.avatar_path ?? null);
                }
            });
    }, [ferme, user, supabase]);

    async function enregistrerIdentite(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme || !user) return;
        setIdentiteMsg(null);
        const { error } = await supabase.from("member_names").upsert(
            {
                farm_id: ferme.id,
                user_id: user.id,
                display_name: identite.display_name.trim() || null,
                fonction: identite.fonction.trim() || null,
                updated_at: new Date().toISOString(),
            },
            { onConflict: "farm_id,user_id" }
        );
        if (error) setErreur(error.message);
        else {
            setIdentiteMsg("Identité enregistrée : visible par l'équipe et Avicult IA.");
            void recharger();
        }
    }

    /** Redimensionne la photo à 512 px et la convertit en Blob JPEG. */
    async function versBlob(fichier: File): Promise<Blob> {
        const bitmap = await createImageBitmap(fichier);
        const echelle = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(bitmap.width * echelle);
        canvas.height = Math.round(bitmap.height * echelle);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas indisponible");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        return await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error("Conversion impossible"))),
                "image/jpeg",
                0.85
            )
        );
    }

    async function envoyerPhoto(f: File | undefined) {
        if (!f || !f.type.startsWith("image/") || !ferme || !user) return;
        setErreur(null);
        setPhotoEnvoi(true);
        try {
            const blob = await versBlob(f);
            const path = `${ferme.id}/${user.id}.jpg`;
            const { error } = await supabase.storage
                .from("avatars")
                .upload(path, blob, { contentType: "image/jpeg", upsert: true });
            if (error) throw error;
            const { error: errNom } = await supabase.from("member_names").upsert(
                {
                    farm_id: ferme.id,
                    user_id: user.id,
                    display_name: identite.display_name.trim() || null,
                    fonction: identite.fonction.trim() || null,
                    avatar_path: path,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: "farm_id,user_id" }
            );
            if (errNom) throw errNom;
            setAvatarPath(path);
            setPhotoV(Date.now());
            setIdentiteMsg("Photo de profil enregistrée.");
            await recharger();
        } catch (e) {
            setErreur(
                e instanceof Error ? e.message : "Envoi de la photo impossible."
            );
        } finally {
            setPhotoEnvoi(false);
            if (photoRef.current) photoRef.current.value = "";
        }
    }

    async function inviter(e: React.FormEvent) {
        e.preventDefault();
        if (!ferme) return;
        setErreur(null);
        setMsg(null);
        const { error } = await supabase.from("farm_invitations").insert({
            farm_id: ferme.id,
            email: invitation.email.trim().toLowerCase(),
            role: invitation.role,
        });
        if (error) {
            setErreur(error.message.includes("duplicate")
                ? "Une invitation existe déjà pour cette adresse et ce rôle."
                : error.message);
            return;
        }
        setMsg(
            `Invitation créée pour ${invitation.email}. Le lien est valable 7 jours (envoyé par e-mail si SMTP configuré).`
        );
        setInvitation({ email: "", role: "ouvrier" });
    }

    async function changerRole(m: Membre, nouveau: RoleMembre) {
        if (!estProprio || m.role === "proprietaire") return;
        const { error } = await supabase
            .from("farm_members")
            .update({ role: nouveau })
            .eq("farm_id", m.farm_id)
            .eq("user_id", m.user_id);
        if (error) setErreur(error.message);
        else await recharger();
    }

    async function retirer(m: Membre) {
        if (!estProprio || m.role === "proprietaire") return;
        const { error } = await supabase
            .from("farm_members")
            .update({ status: "revoked" })
            .eq("farm_id", m.farm_id)
            .eq("user_id", m.user_id);
        if (error) setErreur(error.message);
        else await recharger();
    }

    if (!ferme) return null;

    return (
        <div className="flex flex-col gap-4">
            <h1 className="text-xl font-bold">Réglages</h1>

            <section className="carte">
                <h2 className="mb-2 font-bold">Ferme</h2>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                        <dt className="etiquette">Nom</dt>
                        <dd className="font-semibold">{ferme.name}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Localité</dt>
                        <dd className="font-semibold">{ferme.location ?? "—"}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Devise</dt>
                        <dd className="font-semibold">{ferme.currency}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Œufs / plateau</dt>
                        <dd className="font-semibold">{ferme.eggs_per_tray}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Téléphone</dt>
                        <dd className="font-semibold">{ferme.phone ?? "—"}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Adresse</dt>
                        <dd className="font-semibold">{ferme.address ?? "—"}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Registre (RC)</dt>
                        <dd className="font-semibold">{ferme.rc_number ?? "—"}</dd>
                    </div>
                    <div>
                        <dt className="etiquette">Signature</dt>
                        <dd className="font-semibold">
                            {ferme.signature_path ? "Configurée ✓" : "Non définie"}
                        </dd>
                    </div>
                </dl>
            </section>

            <section className="carte">
                <h2 className="mb-1 font-bold">Mon identité dans l'équipe</h2>
                <p className="mb-3 text-xs text-slate-500">
                    Cette photo, ce nom et cette fonction sont visibles par
                    l'équipe, dans les messages et pour Avicult IA.
                </p>
                <div className="mb-4 flex items-center gap-4">
                    <input
                        ref={photoRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void envoyerPhoto(e.target.files?.[0])}
                    />
                    <button
                        type="button"
                        onClick={() => photoRef.current?.click()}
                        disabled={photoEnvoi}
                        className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-full bg-green-100 ring-2 ring-green-800/20 transition active:scale-95"
                        aria-label="Changer la photo de profil"
                    >
                        {avatarUrl || urlAvatar(avatarPath) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={
                                    (avatarUrl ?? urlAvatar(avatarPath)) +
                                    "?v=" +
                                    photoV
                                }
                                alt="Ma photo de profil"
                                className="h-full w-full object-cover"
                            />
                        ) : (
                            <span className="flex h-full w-full items-center justify-center text-2xl font-bold text-green-800">
                                {(identite.display_name || user?.email || "?")
                                    .trim()
                                    .split(/\s+/)
                                    .map((w) => w[0])
                                    .slice(0, 2)
                                    .join("")
                                    .toUpperCase()}
                            </span>
                        )}
                        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-green-900/70 py-1 text-[10px] font-semibold text-white">
                            <Camera size={11} />
                            {photoEnvoi ? "…" : "Photo"}
                        </span>
                    </button>
                    <p className="text-xs text-slate-500">
                        Appuyez sur la photo pour la changer.
                        <br />
                        Format JPG/PNG, redimensionnée automatiquement.
                    </p>
                </div>
                <form onSubmit={enregistrerIdentite} className="flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Nom affiché</span>
                            <input
                                className="champ"
                                maxLength={80}
                                value={identite.display_name}
                                onChange={(e) =>
                                    setIdentite((i) => ({
                                        ...i,
                                        display_name: e.target.value,
                                    }))
                                }
                                placeholder="Ex : Dr. Koné"
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Fonction</span>
                            <input
                                className="champ"
                                maxLength={80}
                                value={identite.fonction}
                                onChange={(e) =>
                                    setIdentite((i) => ({
                                        ...i,
                                        fonction: e.target.value,
                                    }))
                                }
                                placeholder="Ex : Vétérinaire"
                            />
                        </label>
                    </div>
                    <button type="submit" className="btn-primaire">
                        Enregistrer
                    </button>
                    {identiteMsg && (
                        <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                            {identiteMsg}
                        </p>
                    )}
                </form>
            </section>

            {gereProduits && (
                <section className="carte">
                    <h2 className="mb-1 font-bold">Entreprise et reçus</h2>
                    <p className="mb-3 text-sm text-slate-500">
                        Ces informations apparaissent sur les reçus de vente
                        remis aux clients.
                    </p>
                    <form
                        onSubmit={enregistrerEntreprise}
                        className="flex flex-col gap-3"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Téléphone</span>
                                <input
                                    className="champ"
                                    value={entreprise.phone}
                                    onChange={(e) =>
                                        setEntreprise((x) => ({
                                            ...x,
                                            phone: e.target.value,
                                        }))
                                    }
                                    placeholder="+226 00 00 00 00"
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">
                                    N° registre (RC)
                                </span>
                                <input
                                    className="champ"
                                    value={entreprise.rc_number}
                                    onChange={(e) =>
                                        setEntreprise((x) => ({
                                            ...x,
                                            rc_number: e.target.value,
                                        }))
                                    }
                                    placeholder="RC-2024-0001"
                                />
                            </label>
                        </div>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Adresse</span>
                            <input
                                className="champ"
                                value={entreprise.address}
                                onChange={(e) =>
                                    setEntreprise((x) => ({
                                        ...x,
                                        address: e.target.value,
                                    }))
                                }
                                placeholder="Quartier, ville, pays"
                            />
                        </label>
                        {signature && !signature.startsWith("data:") && (
                            <div>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={signature}
                                    alt="Signature actuelle"
                                    className="h-16 rounded-lg border border-slate-200 bg-white object-contain"
                                />
                                <p className="mt-1 text-xs text-slate-500">
                                    Signature actuelle — redessinez ci-dessous
                                    pour la remplacer.
                                </p>
                            </div>
                        )}
                        <SignaturePad onChange={setSignature} />
                        <button type="submit" className="btn-primaire">
                            Enregistrer
                        </button>
                    </form>
                </section>
            )}

            {gereProduits && (
                <section className="carte">
                    <h2 className="mb-1 font-bold">Produits vendus</h2>
                    <p className="mb-3 text-sm text-slate-500">
                        Gérez vos articles de vente : prix, unité, activation.
                        Ces produits apparaissent dans le formulaire Ventes.
                    </p>
                    <form
                        onSubmit={ajouterProduit}
                        className="mb-4 flex flex-col gap-2 rounded-xl bg-slate-50 p-3"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Nom</span>
                                <input
                                    required
                                    className="champ"
                                    value={produitForm.label}
                                    onChange={(e) =>
                                        setProduitForm((f) => ({
                                            ...f,
                                            label: e.target.value,
                                        }))
                                    }
                                    placeholder="Ex : Œufs blancs"
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Unité</span>
                                <input
                                    className="champ"
                                    value={produitForm.unit_label}
                                    onChange={(e) =>
                                        setProduitForm((f) => ({
                                            ...f,
                                            unit_label: e.target.value,
                                        }))
                                    }
                                    placeholder="Ex : plateau, pièce"
                                />
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Type</span>
                                <select
                                    className="champ"
                                    value={produitForm.kind}
                                    onChange={(e) =>
                                        setProduitForm((f) => ({
                                            ...f,
                                            kind: e.target
                                                .value as ProduitVente["kind"],
                                        }))
                                    }
                                >
                                    <option value="oeufs">Œufs</option>
                                    <option value="volaille">Volailles</option>
                                    <option value="fumier">Fientes</option>
                                    <option value="autre">Autre</option>
                                </select>
                            </label>
                            <label className="flex flex-col gap-1">
                                <span className="etiquette">Prix (F)</span>
                                <input
                                    type="number"
                                    min="0"
                                    className="champ"
                                    value={produitForm.default_price}
                                    onChange={(e) =>
                                        setProduitForm((f) => ({
                                            ...f,
                                            default_price: e.target.value,
                                        }))
                                    }
                                    placeholder="2600"
                                />
                            </label>
                        </div>
                        <button type="submit" className="btn-primaire">
                            Ajouter le produit
                        </button>
                    </form>
                    <ul className="flex flex-col gap-2">
                        {produits.map((p) => (
                            <li
                                key={p.slug}
                                className={`flex items-center justify-between gap-2 rounded-xl p-3 ${
                                    p.active ? "bg-slate-50" : "bg-slate-100 opacity-60"
                                }`}
                            >
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold">
                                        {p.label}
                                        <span className="ml-1 font-normal text-slate-500">
                                            ({p.unit_label})
                                        </span>
                                    </p>
                                </div>
                                <input
                                    type="number"
                                    min="0"
                                    className="champ min-h-9! w-24! px-2! text-sm"
                                    defaultValue={p.default_price}
                                    onBlur={(e) => {
                                        if (
                                            e.target.value !==
                                            String(p.default_price)
                                        ) {
                                            setPrixBrouillon((b) => ({
                                                ...b,
                                                [p.slug]: e.target.value,
                                            }));
                                            void majPrix(p);
                                        }
                                    }}
                                />
                                <button
                                    onClick={() => void basculerActif(p)}
                                    className={`rounded-lg px-2 py-1 text-xs font-semibold ${
                                        p.active
                                            ? "bg-green-100 text-green-800"
                                            : "bg-slate-200 text-slate-600"
                                    }`}
                                >
                                    {p.active ? "Actif" : "Inactif"}
                                </button>
                                <button
                                    onClick={() => void supprimerProduit(p)}
                                    className="text-xs font-semibold text-red-700 underline"
                                >
                                    Suppr.
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {(estProprio || estGestionnaire) && (
                <section className="carte">
                    <h2 className="mb-2 font-bold">Membres</h2>
                    <ul className="mb-3 flex flex-col gap-2">
                        {membres.map((m) => (
                            <li
                                key={m.user_id}
                                className="flex items-center justify-between rounded-xl bg-slate-50 p-3"
                            >
                                <div>
                                    <p className="text-sm font-semibold">
                                        {annuaire.find(
                                            (a) => a.user_id === m.user_id
                                        )?.label ?? `${m.user_id.slice(0, 8)}…`}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        {m.status}
                                        {annuaire.find((a) => a.user_id === m.user_id)
                                            ?.detail
                                            ? ` · ${annuaire.find((a) => a.user_id === m.user_id)?.detail}`
                                            : ""}
                                    </p>
                                </div>
                                {estProprio && m.role !== "proprietaire" && (
                                    <div className="flex items-center gap-2">
                                        <select
                                            className="champ min-h-9! w-auto! px-2! text-sm"
                                            value={m.role}
                                            onChange={(e) =>
                                                void changerRole(
                                                    m,
                                                    e.target.value as RoleMembre
                                                )
                                            }
                                        >
                                            {ROLES.map((r) => (
                                                <option key={r.value} value={r.value}>
                                                    {r.label}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            onClick={() => void retirer(m)}
                                            className="text-xs font-semibold text-red-700 underline"
                                        >
                                            Retirer
                                        </button>
                                    </div>
                                )}
                                {!estProprio && (
                                    <span className="text-sm font-medium capitalize">
                                        {m.role}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                    <form onSubmit={inviter} className="flex flex-col gap-2">
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Inviter par e-mail</span>
                            <input
                                type="email"
                                required
                                className="champ"
                                value={invitation.email}
                                onChange={(e) =>
                                    setInvitation((i) => ({
                                        ...i,
                                        email: e.target.value,
                                    }))
                                }
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="etiquette">Rôle</span>
                            <select
                                className="champ"
                                value={invitation.role}
                                onChange={(e) =>
                                    setInvitation((i) => ({
                                        ...i,
                                        role: e.target.value as RoleMembre,
                                    }))
                                }
                            >
                                {ROLES.map((r) => (
                                    <option key={r.value} value={r.value}>
                                        {r.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button type="submit" className="btn-primaire">
                            Envoyer l'invitation
                        </button>
                    </form>
                </section>
            )}

            {estProprio && audit.length > 0 && (
                <section className="carte">
                    <h2 className="mb-2 font-bold">Actions de Avicult IA</h2>
                    <ul className="flex flex-col gap-1 text-sm">
                        {audit.map((a) => (
                            <li
                                key={a.id}
                                className="flex justify-between rounded-lg bg-slate-50 px-3 py-2"
                            >
                                <span className="font-medium">{a.tool}</span>
                                <span className="text-slate-500">
                                    {a.status} · {formatDate(a.created_at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {erreur && (
                <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
                    {erreur}
                </p>
            )}
            {msg && (
                <p className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-800">
                    {msg}
                </p>
            )}
        </div>
    );
}
