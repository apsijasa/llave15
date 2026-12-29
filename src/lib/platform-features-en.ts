/** Páginas por función en inglés (`/en/features/<slug>`). Mismo orden que el español. */
import type { FeaturePage } from "./platform-features.ts";

export const PLATFORM_FEATURES_EN: readonly FeaturePage[] = [
  {
    slug: "online-booking",
    name: "Online booking",
    title: "Online booking for bike shops — Llave 15",
    description:
      "A booking page for your bike shop: opening hours, daily capacity, home pickup and customer emails.",
    heading: "Online booking for your bike shop",
    lead: "Customers pick a day and time from their phone, without calling or texting, and your schedule stays up to date.",
    sections: [
      {
        title: "Your own booking page",
        body: "Each shop gets a page with its name and logo. Link it from your website, your Instagram profile or a message.",
      },
      {
        title: "Your hours and capacity",
        body: "You set the drop-off hours and how many bikes you take per day. A slot that is already taken is not offered again.",
      },
      {
        title: "Home pickup",
        body: "If you pick up bikes, you choose the areas and the fee, and the customer asks for it when booking.",
      },
      {
        title: "Automatic emails",
        body: "The customer gets a confirmation with a cancellation link and a reminder the day before. The shop is notified of each booking.",
      },
    ],
  },
  {
    slug: "tablet-check-in",
    name: "Tablet check-in",
    title: "Tablet check-in for bikes, with photos and signature — Llave 15",
    description:
      "Record customer, bike, intake checklist, photos and signature on a tablet at your bike shop.",
    heading: "Check bikes in on a tablet",
    lead: "Put in writing how each bike arrived, with the customer there and no paper.",
    sections: [
      {
        title: "Customer and bike",
        body: "Find a returning customer or add them on the spot. Each bike keeps its work order history.",
      },
      {
        title: "Intake checklist",
        body: "Brakes, chain, drivetrain, wheels, tires, general condition and visible issues: each one is marked OK, Check or Bad.",
      },
      {
        title: "Photos and signature",
        body: "Take photos with the tablet camera and get the customer's signature on the same screen.",
      },
      {
        title: "From a booking",
        body: "If the customer booked online, check-in starts with their details already filled in.",
      },
    ],
  },
  {
    slug: "work-orders",
    name: "Work orders",
    title: "Work orders for bike shops — Llave 15",
    description:
      "Work orders with diagnosis, parts, labor, customer approval by link and quality control.",
    heading: "Work orders for bike shops",
    lead: "Every job has a work order with its status, so the team knows what is pending and who has it.",
    sections: [
      {
        title: "Clear stages",
        body: "Created, diagnosis, awaiting approval, in progress, waiting for parts, ready for pickup and picked up.",
      },
      {
        title: "Parts and labor",
        body: "Add services from your catalog and parts from inventory to the order, and the total is worked out for you.",
      },
      {
        title: "Approval by link",
        body: "If extra work comes up, the customer approves or declines it from a link, and the answer is recorded.",
      },
      {
        title: "Quality control",
        body: "Before a bike is marked ready, brakes, shifting, wheels, bolt torque, tires, test ride and cleaning are checked.",
      },
    ],
  },
  {
    slug: "customer-updates",
    name: "Customer updates",
    title: "Service tracking and reports for your customers — Llave 15",
    description:
      "Your customer can check their bike's status, gets a pickup notice and receives a service report with your shop's brand.",
    heading: "Bike tracking for your customers",
    lead: "Fewer messages asking how the bike is going, because the customer can check at any time.",
    sections: [
      {
        title: "Status online",
        body: "A link shows the current status, the estimated delivery date and the order history. No customer account needed.",
      },
      {
        title: "Pickup notice",
        body: "When the bike is ready, the customer gets an email with the amount and the pickup hours.",
      },
      {
        title: "Service report",
        body: "The report brings together the inspection points, before and after photos and the next suggested service.",
      },
      {
        title: "Your shop's brand",
        body: "The emails and pages your customer sees carry your shop's name.",
      },
    ],
  },
  {
    slug: "inventory-and-cash",
    name: "Inventory, cash and sales",
    title: "Inventory, cash and sales for bike shops — Llave 15",
    description:
      "Track stock, purchases, expenses, counter sales and daily cash reconciliation for your bike shop.",
    heading: "Inventory and cash for your bike shop",
    lead: "The parts you use and the sales you make are recorded in one place.",
    sections: [
      {
        title: "Stock with movement history",
        body: "Every receipt, sale, workshop use and adjustment is recorded.",
      },
      {
        title: "Purchases and expenses",
        body: "Keep suppliers, purchase orders and expenses. You can start a purchase by uploading the invoice and reviewing its lines.",
      },
      {
        title: "Counter sales",
        body: "Sell parts and accessories without opening a work order, and record the payment method.",
      },
      {
        title: "Cash reconciliation",
        body: "Open and close the register each day and compare the counted cash with what was recorded.",
      },
    ],
  },
  {
    slug: "technical-library",
    name: "Technical library",
    title: "Technical library for bike mechanics — Llave 15",
    description:
      "Procedures, compatibility notes and component sheets at hand while you work on the bike.",
    heading: "A technical library for bike mechanics",
    lead: "The information you need at the workbench, inside the same system.",
    sections: [
      {
        title: "Procedures",
        body: "Follow the steps of a job while you do it.",
      },
      {
        title: "Compatibility",
        body: "Check which components work together before ordering a part.",
      },
      {
        title: "Component sheets",
        body: "Look up a component and see its details and documents.",
      },
      {
        title: "From the work order",
        body: "The mechanic opens the library from the order they are working on and saves their diagnosis.",
      },
    ],
  },
];
