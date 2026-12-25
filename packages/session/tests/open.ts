import { sampleDoc, type Sample } from '../../core/tests/helpers';
import { createSession } from '../src/index';

/** a new session with one of the samples */
export const open = (id: Sample) => createSession(sampleDoc(id));
