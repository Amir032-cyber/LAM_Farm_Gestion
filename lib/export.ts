"use client";

// Export CSV lisible directement par Excel (séparateur « ; » et BOM UTF-8
// pour que les accents français s'affichent correctement).

export function telechargerCSV(
    nomFichier: string,
    entetes: string[],
    lignes: (string | number | null | undefined)[][]
) {
    const echapper = (v: string | number | null | undefined) => {
        const s = v === null || v === undefined ? "" : String(v);
        return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv =
        "\uFEFF" +
        [entetes, ...lignes]
            .map((l) => l.map(echapper).join(";"))
            .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nomFichier}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}
