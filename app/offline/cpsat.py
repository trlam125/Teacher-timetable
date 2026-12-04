"""Small integer-model frontend for the Android CP-SAT JNI engine.

This is intentionally only the API used by Smart TKB, not a replacement for the
OR-Tools Python package. It emits the official v9.12 CpModelProto. Android runs
the official C++ SolveCpModel; desktop parity tests use the official Python API.
"""
import base64
import threading

from app.offline.proto import cp_model_pb2, sat_parameters_pb2

UNKNOWN, MODEL_INVALID, FEASIBLE, INFEASIBLE, OPTIMAL = 0, 1, 2, 3, 4
MIN_INT, MAX_INT = -(1 << 63), (1 << 63) - 1


class Expr:
    def __init__(self, terms=None, offset=0):
        self.terms, self.offset = terms or {}, int(offset)

    @staticmethod
    def of(value):
        if isinstance(value, Expr):
            return value
        if isinstance(value, int):
            return Expr(offset=value)
        raise TypeError("CP-SAT accepts integer expressions only")

    def __add__(self, other):
        other = Expr.of(other)
        terms = self.terms.copy()
        for index, coefficient in other.terms.items():
            terms[index] = terms.get(index, 0) + coefficient
            if terms[index] == 0:
                del terms[index]
        return Expr(terms, self.offset + other.offset)

    __radd__ = __add__
    def __neg__(self): return self * -1
    def __sub__(self, other): return self + -Expr.of(other)
    def __rsub__(self, other): return Expr.of(other) + -self
    def __mul__(self, factor):
        if not isinstance(factor, int): raise TypeError("Integer coefficients required")
        return Expr({i: c * factor for i, c in self.terms.items() if c * factor}, self.offset * factor)
    __rmul__ = __mul__
    def __eq__(self, other): return Bound(self - other, 0, 0)
    def __le__(self, other): return Bound(self - other, MIN_INT, 0)
    def __ge__(self, other): return Bound(self - other, 0, MAX_INT)
    def __lt__(self, other): return Bound(self - other, MIN_INT, -1)
    def __gt__(self, other): return Bound(self - other, 1, MAX_INT)
    def __bool__(self): raise TypeError("An expression cannot be used as a Boolean")


class Var(Expr):
    def __init__(self, index, boolean):
        super().__init__({index: 1})
        self.index, self.boolean = index, boolean
    def Not(self):
        if not self.boolean: raise TypeError("Only Boolean variables can be negated")
        return Literal(self.index)


class Literal(Expr):
    def __init__(self, index):
        super().__init__({index: -1}, 1)
        self.index = index
    def Not(self): return Var(self.index, True)


class Bound:
    def __init__(self, expression, lower, upper):
        self.expression, self.lower, self.upper = expression, lower, upper
    def __bool__(self): raise TypeError("A constraint cannot be used as a Boolean")


class Constraint:
    def __init__(self, model, proto): self.model, self.proto = model, proto
    def OnlyEnforceIf(self, *literals):
        if len(literals) == 1 and isinstance(literals[0], (list, tuple)): literals = literals[0]
        self.proto.enforcement_literal.extend(self.model.literal(item) for item in literals)
        return self


class CpModel:
    def __init__(self): self.proto = cp_model_pb2.CpModelProto()
    def NewIntVar(self, lower, upper, name):
        index = len(self.proto.variables)
        self.proto.variables.add(name=name, domain=[lower, upper])
        return Var(index, lower == 0 and upper == 1)
    def NewBoolVar(self, name): return self.NewIntVar(0, 1, name)
    def literal(self, value):
        if isinstance(value, Literal): return -value.index - 1
        if isinstance(value, Var) and value.boolean: return value.index
        if isinstance(value, int) and value in (0, 1):
            var = self.NewIntVar(value, value, "")
            return var.index
        raise TypeError("Boolean literal required")
    def Add(self, bound):
        if isinstance(bound, bool): return self.AddBoolOr([bound] if bound else [])
        if not isinstance(bound, Bound): raise TypeError("Linear constraint required")
        expression = bound.expression
        proto = self.proto.constraints.add()
        proto.linear.vars.extend(expression.terms)
        proto.linear.coeffs.extend(expression.terms.values())
        proto.linear.domain.extend([max(MIN_INT, bound.lower - expression.offset),
                                    min(MAX_INT, bound.upper - expression.offset)])
        return Constraint(self, proto)
    def AddBoolOr(self, literals):
        proto = self.proto.constraints.add()
        proto.bool_or.SetInParent()
        proto.bool_or.literals.extend(self.literal(item) for item in literals)
        return Constraint(self, proto)
    def AddBoolAnd(self, literals):
        proto = self.proto.constraints.add()
        proto.bool_and.SetInParent()
        proto.bool_and.literals.extend(self.literal(item) for item in literals)
        return Constraint(self, proto)
    def AddHint(self, variable, value):
        self.proto.solution_hint.vars.append(variable.index)
        self.proto.solution_hint.values.append(int(value))
    def Minimize(self, expression):
        expression = Expr.of(expression)
        self.proto.ClearField("objective")
        self.proto.objective.vars.extend(expression.terms)
        self.proto.objective.coeffs.extend(expression.terms.values())
        self.proto.objective.offset = expression.offset
        self.proto.objective.scaling_factor = 1


class CpSolver:
    def __init__(self):
        self.parameters = sat_parameters_pb2.SatParameters()
        self.response = cp_model_pb2.CpSolverResponse()

    def Solve(self, model):
        from java import jclass
        from app.scheduling.solver.context import cancellation_event
        bridge = jclass("vn.smarttkb.offline.NativeCpSat")
        handle = bridge.create()
        event = cancellation_event()
        finished = threading.Event()
        def cancel():
            while not finished.wait(0.05):
                if event is not None and event.is_set():
                    bridge.cancel(handle)
                    return
        watcher = threading.Thread(target=cancel, daemon=True)
        watcher.start()
        try:
            if event is not None and event.is_set(): bridge.cancel(handle)
            encoded = bridge.solve(handle, base64.b64encode(model.proto.SerializeToString()).decode(),
                                   base64.b64encode(self.parameters.SerializeToString()).decode())
            self.response.ParseFromString(base64.b64decode(str(encoded)))
            if self.response.status == MODEL_INVALID:
                raise ValueError("CP-SAT rejected model: " + self.response.solution_info)
            return self.response.status
        finally:
            finished.set()
            watcher.join()
            bridge.release(handle)

    def Value(self, expression):
        expression = Expr.of(expression)
        return expression.offset + sum(c * self.response.solution[i] for i, c in expression.terms.items())
    def StatusName(self, status): return cp_model_pb2.CpSolverStatus.Name(status)
    def BestObjectiveBound(self): return self.response.best_objective_bound
    def ObjectiveValue(self): return self.response.objective_value
    def WallTime(self): return self.response.wall_time
