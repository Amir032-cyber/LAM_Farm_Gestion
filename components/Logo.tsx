export default function Logo({ taille = 40 }: { taille?: number }) {
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src="/logo.svg"
            alt="AvicultPro"
            width={taille}
            height={taille}
            className="shrink-0 select-none"
            draggable={false}
        />
    );
}
