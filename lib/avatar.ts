/** URL publique d'un avatar stocké dans le bucket « avatars ». */
export function urlAvatar(path?: string | null): string | null {
    if (!path) return null;
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!base) return null;
    return `${base}/storage/v1/object/public/avatars/${path}`;
}
