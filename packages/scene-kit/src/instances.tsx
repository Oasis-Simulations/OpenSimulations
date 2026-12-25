import { forwardRef, type ComponentProps } from 'react';
import { Instances as DreiInstances, Instance } from '@react-three/drei';
import type { InstancedMesh } from 'three';

/**
 * drei's <Instances> for repeated parts that do not move on their own: rungs, sprinkler heads,
 * bolts.
 *
 * By default drei rebuilds every instance matrix on every frame, which is a large cost for
 * hundreds of parts that never move. Here the matrices are rebuilt only for a few frames after a
 * render of the group, which covers every way these parts can change. An instance's matrix is
 * relative to its parent, so a door that swings still carries its instances.
 *
 * drei makes room for `limit` instances once, when the group mounts, so another limit is a new group.
 */
export const Instances = forwardRef<InstancedMesh, ComponentProps<typeof DreiInstances>>(function Instances(props, ref) {
  return <DreiInstances key={props.limit} frames={3} {...props} ref={ref} />;
});

export { Instance };
