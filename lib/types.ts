// Types partagés — reflètent supabase/migrations/0001_init.sql

export type RoleMembre =
    | "proprietaire"
    | "gestionnaire"
    | "veterinaire"
    | "comptable"
    | "ouvrier";

export type StatutBande = "active" | "terminee" | "vendue";
export type TypeBande = "pondeuses" | "chair" | "poussins";
export type ModePaiement =
    | "especes"
    | "mobile_money"
    | "virement"
    | "cheque"
    | "depot_banque";

export interface Ferme {
    id: string;
    name: string;
    location: string | null;
    image_path: string | null;
    owner_id: string;
    currency: string;
    eggs_per_tray: number;
    opening_balance: number;
    opening_balance_date: string | null;
    phone?: string | null;
    address?: string | null;
    rc_number?: string | null;
    signature_path?: string | null;
    created_at: string;
}

export interface Membre {
    farm_id: string;
    user_id: string;
    role: RoleMembre;
    status: "invited" | "active" | "revoked";
}

export interface MemberName {
    farm_id: string;
    user_id: string;
    display_name: string | null;
    fonction: string | null;
    avatar_path?: string | null;
}

// ===== Messagerie =====
export type TypeConversation = "direct" | "groupe";
export type TypeMessage = "texte" | "image" | "video" | "fichier" | "audio";

export interface Conversation {
    id: string;
    farm_id: string;
    type: TypeConversation;
    name: string | null;
    created_by: string;
    created_at: string;
}

export interface MembreConversation {
    conversation_id: string;
    user_id: string;
    joined_at: string;
}

export interface MessageChat {
    id: string;
    conversation_id: string;
    sender_id: string;
    kind: TypeMessage;
    body: string | null;
    media_path: string | null;
    media_name: string | null;
    created_at: string;
}

/** Entrée de l'annuaire affichée dans les @mentions. */
export interface ContactEquipe {
    user_id: string;
    label: string;
    detail: string;
    avatar_url?: string | null;
}

export interface Bande {
    id: string;
    farm_id: string;
    code: string;
    kind: TypeBande;
    breed: string | null;
    arrival_date: string;
    age_days_at_arrival: number;
    initial_count: number;
    purchase_total: number;
    supplier_id: string | null;
    status: StatutBande;
    closed_at: string | null;
    created_at: string;
}

export interface LogJournalier {
    id: string;
    farm_id: string;
    batch_id: string;
    log_date: string;
    dead_morning: number;
    dead_evening: number;
    feed_id: string | null;
    feed_kg: number;
    water_l: number | null;
    eggs_collected: number;
    eggs_broken: number;
    laying_rate?: number | null;
    note: string | null;
    observation_ia: string | null;
    created_by: string;
    created_at: string;
}

export interface EcritureJournal {
    id: string;
    farm_id: string;
    batch_id: string | null;
    entry_date: string;
    label: string;
    category: string;
    direction: "recette" | "depense";
    amount: number;
    payment_method: ModePaiement;
    attachment_path: string | null;
    reverses_id: string | null;
    reason: string | null;
    created_by: string;
    created_at: string;
    balance?: number;
}

export interface Aliment {
    id: string;
    farm_id: string;
    name: string;
    bag_weight_kg: number;
}

export interface Fournisseur {
    id: string;
    farm_id: string;
    name: string;
    phone?: string | null;
}

export interface StockVue {
    feed_id: string;
    name: string;
    bag_weight_kg: number;
    stock_kg: number;
    price_per_kg?: number | null;
}

export interface Outil {
    id: string;
    farm_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    total_price: number;
    condition: string;
    purchase_date: string;
    useful_months: number | null;
}

/** Produit vendable géré par la ferme (œufs, volailles, fientes…). */
export interface ProduitVente {
    id: string;
    farm_id: string;
    slug: string;
    label: string;
    unit_label: string;
    kind: "oeufs" | "volaille" | "fumier" | "autre";
    default_price: number;
    active: boolean;
    sort_order: number;
}

export interface Vente {
    id: string;
    farm_id: string;
    customer_id: string | null;
    batch_id: string | null;
    sale_date: string;
    product: string;
    quantity: number;
    unit_price: number;
    total: number;
    due_date: string | null;
    cancelled_at: string | null;
    attachment_path?: string | null;
}

export interface Soin {
    id: string;
    farm_id: string;
    batch_id: string;
    done_at: string;
    kind: "vaccin" | "traitement" | "vitamine" | "desinfection";
    product: string;
    lot_number: string | null;
    expiry_date: string | null;
    quantity: string | null;
    withdrawal_until: string | null;
    cost: number;
    performed_by: string | null;
    notes: string | null;
}

// ===== Boutique en ligne =====
export type StatutBoutique = "active" | "ferme";
export type StatutCommande =
    | "nouvelle"
    | "confirmee"
    | "preparee"
    | "livree"
    | "annulee";
export type ModePaiementCommande =
    | "especes"
    | "mobile_money"
    | "livraison"
    | "virement";

export interface Boutique {
    id: string;
    farm_id: string;
    name: string;
    description: string | null;
    phone: string | null;
    whatsapp: string | null;
    address: string | null;
    logo_path: string | null;
    banner_path: string | null;
    currency: string;
    status: StatutBoutique;
    created_at: string;
    updated_at: string;
}

export interface ArticleBoutique {
    id: string;
    shop_id: string;
    farm_id: string;
    name: string;
    description: string | null;
    price: number;
    unit_label: string;
    category: string | null;
    image_path: string | null;
    stock_qty: number | null;
    active: boolean;
    featured: boolean;
    sort_order: number;
    created_at: string;
}

export interface CommandeBoutique {
    id: string;
    farm_id: string;
    shop_id: string;
    customer_name: string;
    phone: string;
    address: string | null;
    note: string | null;
    payment_method: ModePaiementCommande;
    status: StatutCommande;
    total: number;
    rating?: number | null;
    created_at: string;
    updated_at: string;
}

export interface LigneCommande {
    id: string;
    order_id: string;
    item_id: string | null;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
}
