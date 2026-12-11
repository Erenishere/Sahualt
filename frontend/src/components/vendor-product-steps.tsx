import { Icon } from "./icon";
import Link from "next/link";
import styles from "./vendor-product-steps.module.css";

const steps = [
  { id: "basics", icon: "details", label: "Basics" },
  { id: "price-stock", icon: "inventory", label: "Price and stock" },
  { id: "images", icon: "image", label: "Images" },
  { id: "attributes", icon: "offers", label: "Category attributes" },
  { id: "review", icon: "check", label: "Review and publish" },
] as const;

export type VendorProductStep = typeof steps[number]["id"];

export function readVendorProductStep(value: string | null): VendorProductStep | undefined {
  return steps.find(step => step.id === value)?.id;
}

export function VendorProductSteps({ current, href, disabled = false }: {
  current: VendorProductStep;
  href?: (step: VendorProductStep) => string;
  disabled?: boolean;
}) {
  return <nav aria-label="Product authoring steps" className={styles.steps}>
    <ol>
      {steps.map(step => <li key={step.id}>
        {href && !disabled && current !== step.id ? <Link href={href(step.id)} scroll={false}><Icon name={step.icon} size={16} />{step.label}</Link>
          : <span aria-current={current === step.id ? "step" : undefined}><Icon name={step.icon} size={16} />{step.label}</span>}
      </li>)}
    </ol>
  </nav>;
}
