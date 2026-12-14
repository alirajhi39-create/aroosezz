import { CARD_STYLE_IDS } from "@/lib/shared";

/** A greeting card in one of the four designs. Used in the composer preview and on the wall. */
export default function CardFace({
  style,
  text,
  className = "",
}: {
  style: string;
  text: string;
  className?: string;
}) {
  const id = CARD_STYLE_IDS.includes(style) ? style : CARD_STYLE_IDS[0];
  return (
    <div className={`card-face card-${id} ${className}`}>
      <p className="max-w-[22ch] whitespace-pre-wrap">{text}</p>
    </div>
  );
}
