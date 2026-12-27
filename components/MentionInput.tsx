"use client";

import { useMemo, useRef, useState } from "react";
import type { ContactEquipe } from "@/lib/types";

interface Props {
    value: string;
    onChange: (v: string) => void;
    annuaire: ContactEquipe[];
    placeholder?: string;
    className?: string;
    multiline?: boolean;
    rows?: number;
    required?: boolean;
    maxLength?: number;
}

/**
 * Champ de texte avec autocomplétion des membres de l'équipe :
 * taper « @ » propose les employés, le vétérinaire, etc.
 */
export default function MentionInput({
    value,
    onChange,
    annuaire,
    placeholder,
    className = "champ",
    multiline = false,
    rows = 2,
    required,
    maxLength,
}: Props) {
    const [focus, setFocus] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // Requête en cours après le dernier « @ »
    const requete = useMemo(() => {
        const m = value.match(/@([^\s@]{0,30})$/);
        return m ? m[1].toLowerCase() : null;
    }, [value]);

    const suggestions = useMemo(() => {
        if (requete === null || !focus) return [];
        return annuaire
            .filter(
                (c) =>
                    c.label.toLowerCase().includes(requete) ||
                    c.detail.toLowerCase().includes(requete)
            )
            .slice(0, 6);
    }, [requete, annuaire, focus]);

    function choisir(c: ContactEquipe) {
        // Remplace « @requête » par « @Label »
        onChange(value.replace(/@[^\s@]{0,30}$/, `@${c.label} `));
    }

    const comun = {
        value,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            onChange(e.target.value),
        onFocus: () => setFocus(true),
        onBlur: () => setTimeout(() => setFocus(false), 150),
        placeholder,
        className,
        required,
        maxLength,
    };

    return (
        <div ref={ref} className="relative">
            {multiline ? (
                <textarea {...comun} rows={rows} />
            ) : (
                <input {...comun} type="text" />
            )}
            {suggestions.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-[#ded9cf] bg-white shadow-lg">
                    {suggestions.map((c) => (
                        <li key={c.user_id}>
                            <button
                                type="button"
                                // onMouseDown : avant le blur de l'input
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    choisir(c);
                                }}
                                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-green-50"
                            >
                                <span className="text-sm font-semibold text-slate-800">
                                    @{c.label}
                                </span>
                                {c.detail && (
                                    <span className="text-xs text-slate-500">
                                        {c.detail}
                                    </span>
                                )}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
