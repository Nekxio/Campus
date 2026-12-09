export type CourseEditChoice = 'local' | 'saved';
export type CourseConflict = { key: string; path: string[]; base: unknown; local: unknown; saved: unknown };

const object = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === 'object' && !Array.isArray(value);
const equal = (left: unknown, right: unknown): boolean => {
	if (Object.is(left, right)) return true;
	if (Array.isArray(left) && Array.isArray(right))
		return left.length === right.length && left.every((item, index) => equal(item, right[index]));
	if (!object(left) || !object(right)) return false;
	const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
	return [...keys].every((key) => equal(left[key], right[key]));
};
const identity = (item: unknown) =>
	object(item) && typeof item.id === 'string'
		? item.id
		: object(item) && typeof item.assessmentId === 'string'
			? item.assessmentId
			: null;

export const reconcileCourseEdits = <T>(
	base: T,
	local: T,
	saved: T,
	choices: Record<string, CourseEditChoice> = {}
) => {
	const conflicts: CourseConflict[] = [];
	const merge = (origin: unknown, mine: unknown, current: unknown, path: string[]): unknown => {
		if (equal(origin, mine) || equal(mine, current) || path.at(-1) === 'expectedRevision') return current;
		if (equal(origin, current)) return mine;
		if (object(origin) && object(mine) && object(current)) {
			const output: Record<string, unknown> = {};
			for (const key of new Set([...Object.keys(origin), ...Object.keys(mine), ...Object.keys(current)])) {
				const value = merge(origin[key], mine[key], current[key], [...path, key]);
				if (value !== undefined) output[key] = value;
			}
			return output;
		}
		if (Array.isArray(origin) && Array.isArray(mine) && Array.isArray(current)) {
			const collections = [origin, mine, current].map((rows) => new Map(rows.map((item) => [identity(item), item])));
			const [initial, edited, remote] = collections;
			if (collections.every((map, index) => !map.has(null) && map.size === [origin, mine, current][index].length)) {
				const originalOrder = [...initial.keys()].filter((id) => edited.has(id) && remote.has(id));
				const localOrder = [...edited.keys()].filter((id) => originalOrder.includes(id));
				const remoteOrder = [...remote.keys()].filter((id) => originalOrder.includes(id));
				const localReordered = !equal(originalOrder, localOrder);
				const remoteReordered = !equal(originalOrder, remoteOrder);
				if (!localReordered || !remoteReordered || equal(localOrder, remoteOrder)) {
					const primary =
						localReordered || (!remoteReordered && equal([...remote.keys()], [...initial.keys()])) ? edited : remote;
					const secondary = primary === edited ? remote : edited;
					const order = [...new Set([...primary.keys(), ...secondary.keys(), ...initial.keys()])];
					return order.flatMap((id) => {
						const value = merge(initial.get(id), edited.get(id), remote.get(id), [...path, id!]);
						return value === undefined ? [] : [value];
					});
				}
			}
		}
		const key = JSON.stringify(path);
		if (choices[key]) return choices[key] === 'saved' ? current : mine;
		conflicts.push({ key, path, base: origin, local: mine, saved: current });
		return mine;
	};
	const value = merge(base, local, saved, []) as T;
	return { value, conflicts };
};
