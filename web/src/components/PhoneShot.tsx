/** A screenshot of the Lezgo app in a plain phone frame. */
export function PhoneShot({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[2rem] border-[6px] border-[#34343a] bg-[#0b0b0d] shadow-2xl ${className}`}>
      {/* Plain <img>: a static file close to the size it's shown at, so the image optimizer adds nothing. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} width={780} height={1626} decoding="async" className="block h-auto w-full" />
    </div>
  );
}
