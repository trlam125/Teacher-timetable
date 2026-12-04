"""Portable integral max flow for the scheduler's capacity lower bound."""
from collections import deque


class SimpleMaxFlow:
    OPTIMAL = 1

    def __init__(self): self.graph, self.value = {}, 0
    def add_arc_with_capacity(self, source, target, capacity):
        a, b = self.graph.setdefault(source, []), self.graph.setdefault(target, [])
        a.append([target, int(capacity), len(b)])
        b.append([source, 0, len(a) - 1])
    def solve(self, source, sink):
        while True:
            parents = {source: None}
            queue = deque([source])
            while queue and sink not in parents:
                node = queue.popleft()
                for i, (target, capacity, _) in enumerate(self.graph[node]):
                    if capacity and target not in parents:
                        parents[target] = (node, i)
                        queue.append(target)
            if sink not in parents: return self.OPTIMAL
            node, amount = sink, 1 << 60
            while node != source:
                previous, i = parents[node]
                amount = min(amount, self.graph[previous][i][1])
                node = previous
            node = sink
            while node != source:
                previous, i = parents[node]
                edge = self.graph[previous][i]
                edge[1] -= amount
                self.graph[node][edge[2]][1] += amount
                node = previous
            self.value += amount
    def optimal_flow(self): return self.value
