const SHOPS = [
  { name: "Nest Pharmacy", place: "Amawbia and Enugu Agidi, Anambra" },
  { name: "Cutis Aesthetics & Med Spa", place: "Awka, Anambra" },
  { name: "Divamax Quincallerie", place: "Ngaoundéré, Cameroon" },
];

export function ShopsStrip() {
  return (
    <section aria-label="Shops using DumosRx" className="border-b border-lp-ink/15 px-5 py-6 sm:px-[5vw] sm:py-7.5">
      <div className="mx-auto max-w-310 sm:grid sm:grid-cols-3 sm:items-center sm:justify-between sm:gap-x-10 sm:gap-y-4 lp-wide:grid-cols-[auto_repeat(3,auto)]">
        <p className="mb-1 text-base text-lp-ink/70 sm:col-span-full sm:mb-0 lp-wide:col-span-1">Selling with DumosRx</p>
        <ul className="contents">
          {SHOPS.map((shop, index) => (
            <li key={shop.name} className="inline text-[17px] leading-snug font-bold tracking-tight sm:block sm:text-lg">
              {shop.name}
              <span className="hidden text-[15px] font-normal tracking-normal text-lp-ink/70 sm:block">{shop.place}</span>
              {index < SHOPS.length - 1 && <span className="sm:hidden">, </span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
