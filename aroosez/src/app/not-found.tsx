import Link from "next/link";
import { SCHOOL_NAME } from "@/lib/shared";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-night px-6 text-center text-sand">
      <div>
        <p className="font-display text-[1.7rem] font-bold text-glow">يا مال العز</p>
        <h1 className="mt-4 font-display text-5xl font-bold leading-[1.6]">هذا الرابط غير موجود</h1>
        <p className="mx-auto mt-2 max-w-md text-lg text-sand/85">
          قد يكون الرابط ناقصًا أو كُتب بطريقة مختلفة. صفحة مبادرة {SCHOOL_NAME} على الرابط الرئيسي.
        </p>
        <Link href="/" className="btn btn-gold mt-8">
          افتح صفحة المبادرة
        </Link>
      </div>
    </main>
  );
}
