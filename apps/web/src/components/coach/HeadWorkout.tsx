import type { Session } from "../../../../coach/src/training";
import { liftDose } from "../../../../coach/src/strength";
import styles from "./HeadWorkout.module.css";

export function HeadWorkout({ item, cuesOnly = false }: { item: Session; cuesOnly?: boolean }) {
  return <div className={styles.work}>
    <p>{item.purpose}</p>
    {!cuesOnly && item.lifts?.map(lift => <div className={styles.lift} key={lift.exercise}>
      <strong>{lift.exercise}</strong><span>{liftDose(lift)} · {lift.kg} kg</span>
    </div>)}
    <ol>{item.steps.map((step, index) => <li key={index}>
      <span>{item.stepMinutes ? `${item.stepMinutes[index]} min` : `${index + 1}.`}</span>{step}
    </li>)}</ol>
  </div>;
}
