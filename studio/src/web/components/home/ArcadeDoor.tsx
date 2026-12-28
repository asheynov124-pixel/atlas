import { Link } from 'react-router-dom';
import { Car } from '../arcade/art';
import './door.css';

/** The way into the Arcade. The one loud thing on a quiet page. */
export function ArcadeDoor() {
  return (
    <Link to="/arcade" className="door mt-7 outline-offset-4 outline-accent focus-visible:outline-2 md:mt-10">
      <span className="min-w-0 flex-1">
        <b>Step into the Arcade</b>
        <span>Spin for an idea, race two AIs to build it, and collect the apps you finish.</span>
      </span>
      <span aria-hidden className="cars">
        <Car side="a" />
        <Car side="b" />
      </span>
    </Link>
  );
}
