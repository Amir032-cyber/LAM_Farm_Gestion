"use client";

import { useRef, useState } from "react";
import { Eraser } from "lucide-react";

/**
 * Pad de signature électronique : l'utilisateur dessine sa signature
 * au doigt ou à la souris. `onChange` reçoit le dataURL PNG (ou null).
 */
export default function SignaturePad({
    onChange,
}: {
    onChange: (dataUrl: string | null) => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const dessin = useRef(false);
    const [aSigne, setASigne] = useState(false);

    function position(e: React.PointerEvent<HTMLCanvasElement>) {
        const c = canvasRef.current;
        if (!c) return { x: 0, y: 0 };
        const r = c.getBoundingClientRect();
        return {
            x: ((e.clientX - r.left) / r.width) * c.width,
            y: ((e.clientY - r.top) / r.height) * c.height,
        };
    }

    function commencer(e: React.PointerEvent<HTMLCanvasElement>) {
        const c = canvasRef.current;
        const ctx = c?.getContext("2d");
        if (!c || !ctx) return;
        dessin.current = true;
        c.setPointerCapture(e.pointerId);
        const { x, y } = position(e);
        ctx.beginPath();
        ctx.moveTo(x, y);
    }

    function bouger(e: React.PointerEvent<HTMLCanvasElement>) {
        if (!dessin.current) return;
        const c = canvasRef.current;
        const ctx = c?.getContext("2d");
        if (!c || !ctx) return;
        const { x, y } = position(e);
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#1d4a38";
        ctx.lineTo(x, y);
        ctx.stroke();
        if (!aSigne) {
            setASigne(true);
            onChange(c.toDataURL("image/png"));
        }
    }

    function relacher() {
        dessin.current = false;
        const c = canvasRef.current;
        if (c && aSigne) onChange(c.toDataURL("image/png"));
    }

    function effacer() {
        const c = canvasRef.current;
        const ctx = c?.getContext("2d");
        if (!c || !ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        setASigne(false);
        onChange(null);
    }

    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
                <span className="etiquette">Signature électronique</span>
                <button
                    type="button"
                    onClick={effacer}
                    className="flex items-center gap-1 text-xs font-semibold text-slate-500"
                >
                    <Eraser size={14} /> Effacer
                </button>
            </div>
            <canvas
                ref={canvasRef}
                width={560}
                height={160}
                onPointerDown={commencer}
                onPointerMove={bouger}
                onPointerUp={relacher}
                onPointerLeave={relacher}
                className="w-full touch-none rounded-xl border-2 border-dashed border-slate-300 bg-white"
                style={{ aspectRatio: "560 / 160" }}
            />
            <p className="text-xs text-slate-500">
                Signez dans le cadre — elle apparaîtra sur vos reçus de vente.
            </p>
        </div>
    );
}
