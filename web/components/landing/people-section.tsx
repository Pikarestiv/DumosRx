import { SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { LandingButton } from "./landing-button";
import { SectionHeading } from "./section-heading";

const OWNERS = [
  {
    name: "Cynthia Adaeze",
    role: "Owner, Nest Pharmacy, Amawbia and Enugu Agidi",
    report:
      "Cynthia enters new stock easily and checks her sales from anywhere. She loves how fast we add the features she asks for. Her staff find it easier to use than what they had before.",
  },
  {
    name: "Favour Mbonu",
    role: "Owner, Divamax Quincallerie, Ngaoundéré",
    report:
      "Favour says DumosRx is working unbelievably well for her store. We've also helped her fix computer and printer problems that had nothing to do with it.",
  },
];

const CARD = "flex flex-col gap-4 rounded-[22px] border-[1.5px] p-4.5 sm:gap-5.5 sm:p-6.5";

export function PeopleSection() {
  return (
    <section id="people" className="px-5 py-10.5 sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <SectionHeading
          title="What shop owners say about DumosRx"
          lead="Cynthia had tried other inventory apps at Nest Pharmacy, and they kept failing her. We built DumosRx to replace them. Then she told Favour about it."
        />
        <div className="grid gap-3 sm:gap-5 md:grid-cols-3">
          {OWNERS.map((owner) => (
            <article key={owner.name} className={`${CARD} border-lp-ink/15`}>
              <p className="flex-1 text-[17px] leading-normal tracking-tight text-pretty sm:text-[19px]">{owner.report}</p>
              <div>
                <b className="block text-[17px] leading-snug">{owner.name}</b>
                <span className="block text-[15px] leading-snug text-lp-ink/70">{owner.role}</span>
              </div>
            </article>
          ))}
          <article className={`${CARD} on-blue border-lp-blue bg-lp-blue text-white`}>
            <h3 className="-mb-2 text-[clamp(23px,2.2vw,30px)] leading-tight font-bold tracking-tight">Stuck? We'll fix it with you.</h3>
            <p className="flex-1 text-[17px] leading-normal sm:text-[19px]">
              Message us on WhatsApp. If it needs more than a chat, we can connect to your computer and sort it out while you watch.
              We've done it for both of them.
            </p>
            <LandingButton href={SALES_WHATSAPP_URL} variant="white" className="self-start">
              Message us
            </LandingButton>
          </article>
        </div>
      </div>
    </section>
  );
}
