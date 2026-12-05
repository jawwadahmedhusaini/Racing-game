"""Build the original APEX RUSH road cars with Blender 4.3 or later.

blender -b --factory-startup --python scripts/build-phase5-road-cars.py
All design coordinates are meters in the game's right/up/front coordinate system.
"""

from collections import defaultdict
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vehicle_primitives import material, mesh, point

ROOT = Path(__file__).resolve().parent.parent
SIDES = (-1, 1)
TAU = math.tau


@dataclass(frozen=True)
class Car:
    id: str
    name: str
    length: float
    width: float
    height: float
    axles: tuple
    tire_radius: float
    tire_width: tuple
    color: tuple
    sections: tuple
    cabin: tuple
    exhaust: tuple
    bonnet: tuple
    cockpit: tuple
    description: str


# The body sections give the normalized longitudinal station, half-width
# multiplier, and shoulder height. The cabin stations define width, height,
# and longitudinal position for the glazing and structural rails.
CARS = (
    Car(
        'rill', 'Velora Rill', 4.17, 1.76, 1.43, (-1.23, 1.31), .319,
        (.203, .211), (.89, .19, .055),
        ((-1, .82, .82), (-.92, .94, .89), (-.71, .98, .94),
         (-.59, 1, .95), (-.33, .96, .94), (.04, .95, .94),
         (.39, .97, .925), (.64, 1, .865), (.82, .96, .75),
         (.94, .86, .656), (1, .76, .61)),
        ((.77, .919, .808), (.647, 1.386, .20),
         (.635, 1.384, -.99), (.747, .905, -1.785)),
        (.56, .28, -2.073), (0, 1.025, 1.36), (-.35, 1.25, -.18),
        'Upright front-drive hot hatch with a short bonnet, split-spoke wheels, and tall rear lighting.',
    ),
    Car(
        'sirocco', 'Novara Sirocco', 4.02, 1.83, 1.21, (-1.16, 1.22), .315,
        (.227, .221), (.12, .37, .6),
        ((-1, .69, .58), (-.93, .87, .64), (-.76, .965, .74),
         (-.58, 1, .787), (-.38, .93, .755), (.03, .87, .72),
         (.39, .93, .742), (.62, 1, .77), (.79, .96, .694),
         (.92, .86, .595), (1, .70, .52)),
        ((.698, .75, .612), (.55, 1.19, .183),
         (.56, .77, -.79), (.698, .78, -.93)),
        (.62, .25, -1.993), (0, .89, 1.27), (-.34, 1.15, -.24),
        'Open two-seat roadster with a long bonnet, faired roll hoops, round projectors, and turbine wheels.',
    ),
    Car(
        'ember', 'Kairos Ember RS', 4.39, 1.87, 1.26, (-1.29, 1.36), .344,
        (.25, .232), (.72, .61, .45),
        ((-1, .84, .709), (-.92, .95, .759), (-.74, .99, .81),
         (-.59, 1, .849), (-.36, .955, .845), (.05, .92, .827),
         (.39, .96, .832), (.62, 1, .833), (.80, .955, .722),
         (.94, .87, .635), (1, .78, .568)),
        ((.759, .827, .77), (.607, 1.219, .136),
         (.602, 1.198, -.587), (.781, .833, -1.496)),
        (.64, .255, -2.174), (0, .96, 1.44), (-.36, 1.12, -.21),
        'Rear-drive homologation coupe with flared fenders, a fastback cabin, bonnet extractors, and a ducktail.',
    ),
)


def lerp(a, b, t):
    return a + (b - a) * t


def interpolate(sections, station):
    """Cubic Hermite profile with a slope clamp at local extrema."""
    for index, (left, right) in enumerate(zip(sections, sections[1:])):
        if station > right[0]:
            continue
        before = sections[max(0, index - 1)]
        after = sections[min(len(sections) - 1, index + 2)]
        span = right[0] - left[0]
        t = max(0, (station - left[0]) / span)
        values = []
        for i in (1, 2):
            slope = (right[i] - left[i]) / span
            a = (right[i] - before[i]) / (right[0] - before[0])
            b = (after[i] - left[i]) / (after[0] - left[0])
            if (left[i] - before[i]) * slope <= 0:
                a = 0
            if (after[i] - right[i]) * slope <= 0:
                b = 0
            values.append(
                (2 * t**3 - 3 * t**2 + 1) * left[i]
                + (t**3 - 2 * t**2 + t) * a * span
                + (-2 * t**3 + 3 * t**2) * right[i]
                + (t**3 - t**2) * b * span
            )
        return values
    return sections[-1][1:]


class Geometry:
    def __init__(self, car, low):
        self.car = car
        self.low = low
        self.parts = defaultdict(lambda: ([], []))
        self.pivots = {}
        self.materials = {
            'Paint 1': material('Paint 1', car.color, .64, .26),
            'Paint 2': material('Paint 2', (.035, .045, .052), .53, .36),
            'Rubber': material('Rubber', (.013, .017, .02), 0, .86),
            'Wheel wells': material('Wheel wells', (.023, .027, .029), 0, .93),
            'Rim2': material('Rim2', (.48, .55, .6), .87, .25),
            'Wheel graphite': material('Wheel graphite', (.108, .125, .139), .78, .31),
            'Rotor': material('Rotor', (.31, .29, .26), .80, .44),
            'Brightwork': material('Brightwork', (.53, .59, .63), .84, .19),
            'Carbon': material('Carbon', (.032, .042, .05), .36, .46),
            'Grille': material('Grille', (.018, .022, .025), .13, .54),
            'Glass': material('Glass', (.047, .095, .12), .23, .12),
            'Interior': material('Interior', (.058, .065, .073), .07, .68),
            'Interior 3': material('Interior 3', (.14, .17, .19), 0, .76),
            'Caliper': material('Caliper', (.52, .065, .028), .4, .35),
            'Brakelight': material('Brakelight', (.50, .016, .028), .11, .26, (.84, .016, .035)),
            'Headlight': material('Headlight', (.65, .81, .9), .11, .19, (.62, .78, .95)),
            'Reverse': material('Reverse', (.59, .69, .78), .11, .25),
        }

    def add(self, mat, vertices, faces, parent=None):
        part_vertices, part_faces = self.parts[mat, parent]
        start = len(part_vertices)
        part_vertices.extend(vertices)
        part_faces.extend(tuple(start + i for i in face) for face in faces)

    def grid(self, mat, fn, rows, cols, parent=None):
        rows = [i / rows for i in range(rows + 1)] if isinstance(rows, int) else rows
        cols = [i / cols for i in range(cols + 1)] if isinstance(cols, int) else cols
        stride = len(cols)
        vertices = [fn(u, v) for u in rows for v in cols]
        faces = []
        for row in range(len(rows) - 1):
            for col in range(stride - 1):
                index = row * stride + col
                faces.append((index, index + 1, index + stride + 1, index + stride))
        self.add(mat, vertices, faces, parent)

    def prism(self, mat, contour, thickness, parent=None):
        """Give an arbitrary, convex design contour a solid return."""
        width = len(contour)
        vertices = contour + [tuple(a + b for a, b in zip(p, thickness)) for p in contour]
        faces = [tuple(range(width)), tuple(range(2 * width - 1, width - 1, -1))]
        for i in range(width):
            j = (i + 1) % width
            faces.append((i, i + width, j + width, j))
        self.add(mat, vertices, faces, parent)

    def block(self, mat, center, dimensions, chamfer=.01, parent=None):
        x, y, z = center
        a, b, c = (n / 2 for n in dimensions)
        d = min(chamfer, a / 2, b / 2)
        contour = [
            (x + dx, y + dy, z + c) for dx, dy in
            [(-a+d,-b),(a-d,-b),(a,-b+d),(a,b-d),
             (a-d,b),(-a+d,b),(-a,b-d),(-a,-b+d)]
        ]
        self.prism(mat, contour, (0, 0, -2 * c), parent)

    def pipe(self, mat, path, radius, sides=6, parent=None, cyclic=False):
        if self.low:
            sides = max(4, sides - 2)
        positions = [Vector(p) for p in path]
        vertices = []
        for i, p in enumerate(positions):
            a = positions[i - 1] if cyclic or i else p
            b = positions[(i + 1) % len(positions)] if cyclic or i + 1 < len(positions) else p
            tangent = (b - a).normalized()
            axis = Vector((0, 1, 0)) if abs(tangent.y) < .95 else Vector((1, 0, 0))
            normal = tangent.cross(axis).normalized()
            cross = tangent.cross(normal)
            vertices.extend(tuple(p + radius * (normal * math.cos(k * TAU / sides)
                            + cross * math.sin(k * TAU / sides))) for k in range(sides))
        faces = []
        for i in range(len(path) if cyclic else len(path) - 1):
            a, b = i * sides, ((i + 1) % len(path)) * sides
            for j in range(sides):
                k = (j + 1) % sides
                faces.append((a + j, a + k, b + k, b + j))
        if not cyclic:
            faces.extend([tuple(range(sides - 1, -1, -1)),
                          tuple(range(len(vertices) - sides, len(vertices)))])
        self.add(mat, vertices, faces, parent)

    def radial(self, mat, center, profile, axis='x', parent=None, closed=True, segments=None):
        """Revolve a radial section given as (depth from center, radius)."""
        segments = segments or (28 if self.low else 44)
        x, y, z = center
        if axis == 'x':
            fn = lambda d, r, a: (x + d, y + r * math.sin(a), z + r * math.cos(a))
        elif axis == 'y':
            fn = lambda d, r, a: (x + r * math.cos(a), y + d, z + r * math.sin(a))
        else:
            fn = lambda d, r, a: (x + r * math.cos(a), y + r * math.sin(a), z + d)
        vertices = [fn(d, r, i * TAU / segments) for d, r in profile for i in range(segments)]
        faces = []
        for i in range(len(profile) if closed else len(profile) - 1):
            a, b = i * segments, ((i + 1) % len(profile)) * segments
            for j in range(segments):
                k = (j + 1) % segments
                faces.append((a + j, a + k, b + k, b + j))
        if not closed:
            faces.extend([tuple(range(segments - 1, -1, -1)),
                          tuple(range(len(vertices) - segments, len(vertices)))])
        self.add(mat, vertices, faces, parent)

    def export(self):
        parents = {}
        for name, pivot in self.pivots.items():
            obj = bpy.data.objects.new(name, None)
            bpy.context.collection.objects.link(obj)
            obj.location = point(pivot)
            parents[name] = obj

        for (mat, parent), (vertices, faces) in self.parts.items():
            name = 'BrakePad' if mat == 'Caliper' else mat
            if mat == 'Paint 1':
                name = 'body-shell'
            if mat == 'Reverse':
                name = 'reverse-lamp'
            if parent:
                pivot = self.pivots[parent]
                vertices = [tuple(a - b for a, b in zip(v, pivot)) for v in vertices]
            obj = mesh(name, vertices, faces, self.materials[mat])
            if parent:
                obj.parent = parents[parent]
                obj.name = f'{parent} {name}'

        bpy.context.view_layer.update()
        all_points = []
        paint_points = []
        triangles = 0
        for obj in bpy.context.scene.objects:
            if obj.type != 'MESH':
                continue
            points = [obj.matrix_world @ vert.co for vert in obj.data.vertices]
            all_points.extend(points)
            if obj.name == 'body-shell':
                paint_points.extend(points)
            obj.data.calc_loop_triangles()
            triangles += len(obj.data.loop_triangles)

        def dimensions(points):
            # Undo the Blender coordinate convention and report width/height/length.
            return [round(max(p[i] for p in points) - min(p[i] for p in points), 4)
                    for i in (0, 2, 1)]

        name = self.car.id + ('-lod' if self.low else '') + '.glb'
        path = ROOT / 'public' / 'assets' / name
        bpy.ops.export_scene.gltf(
            filepath=str(path), export_format='GLB', export_animations=False,
            export_cameras=False, export_lights=False, export_yup=True, export_extras=False,
            export_texcoords=False, export_tangents=False,
        )
        return {
            'file': 'assets/' + name,
            'bytes': path.stat().st_size,
            'triangles': triangles,
            'overallWidthHeightLengthM': dimensions(all_points),
            'paintWidthHeightLengthM': dimensions(paint_points),
            'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
        }


class Body:
    def __init__(self, geo):
        self.g = geo
        self.car = geo.car
        self.half_length = self.car.length / 2
        self.sill = .166 if self.car.id == 'sirocco' else .185
        self.arch_span = self.car.tire_radius + .075
        self.shoulder_tuck = .033 if self.car.id == 'ember' else .022

    def profile(self, z):
        width, height = interpolate(self.car.sections, z / self.half_length)
        return width * self.car.width / 2, height

    def opening(self, z):
        for axle in self.car.axles:
            t = abs((z - axle) / self.arch_span)
            if t < 1:
                h = 2 * self.car.tire_radius + .041
                return lerp(self.sill, h, (1 - t*t) ** .42)
        return self.sill

    def top(self, x, z):
        width, height = self.profile(z)
        q = min(1, abs(x) / (width - self.shoulder_tuck))
        # All cars carry a crown. The two coupes also have swells over their
        # front wheels, with a deeper hood channel in the Ember.
        crown = .032 if self.car.id == 'ember' else .048
        hood = math.exp(-((z - self.car.axles[1]) / .51) ** 2)
        deck = math.exp(-((z - self.car.axles[0]) / .43) ** 2)
        swell = (hood + deck * .6) * math.exp(-((q - .76) / .19) ** 2)
        return height + crown * (1 - q*q) + .028 * swell

    def side(self, z, t, side):
        width, _ = self.profile(z)
        shoulder = self.top(width - self.shoulder_tuck, z)
        bottom = self.opening(z)
        x = width - self.shoulder_tuck * (1 - t)
        x += .018 * math.sin(math.pi * t)
        x -= .045 * t**4 * (1 - min(1, (bottom - self.sill) / .23))
        return (side * x, lerp(shoulder, bottom, t), z)

    def side_at(self, z, y, side, offset=.003):
        _, top, _ = self.side(z, 0, side)
        _, bottom, _ = self.side(z, 1, side)
        t = min(1, max(0, (top - y) / (top - bottom)))
        x, _, _ = self.side(z, t, side)
        return (x + side * offset, y, z)

    def edge_z(self, x, front):
        f = 1 if front else -1
        w = self.profile(f * self.half_length)[0] - self.shoulder_tuck
        return f * (self.half_length - .075 * min(1, (abs(x) / w)**2))

    def skin(self):
        g = self.g
        end = self.half_length
        rows = set(i / (58 if g.low else 94) for i in range((58 if g.low else 94) + 1))
        arch_res = 10 if g.low else 20
        for axle in self.car.axles:
            for i in range(arch_res + 1):
                z = axle - self.arch_span * math.cos(i * math.pi / arch_res)
                rows.add((z + end) / (2 * end))
        rows = sorted(rows)

        def stations(u, lateral):
            z = lerp(-end, end, u)
            # Carry the rounded fascia wrap a short distance into the fenders.
            return z - math.copysign(.075 * lateral**2 * abs(z / end)**14, z)

        def deck(u, v):
            q = v * 2 - 1
            z = stations(u, q)
            width, _ = self.profile(z)
            x = q * (width - self.shoulder_tuck)
            return x, self.top(x, z), z

        if self.car.id == 'sirocco':
            for a, b in [(-end, -.94), (.642, end)]:
                g.grid('Paint 1', lambda u, v: deck((lerp(a, b, u) + end) / (2 * end), v),
                       22 if g.low else 37, 10 if g.low else 18)
            for side in SIDES:
                def roadster_deck(u, v):
                    z = lerp(-.94, .642, u)
                    w = self.profile(z)[0] - self.shoulder_tuck
                    cabin_edge = .64 + .055 * (abs(z + .15) / .80)**2
                    x = side * lerp(cabin_edge, w, v)
                    return x, self.top(x, z), z
                g.grid('Paint 1', roadster_deck, 18 if g.low else 30, 3 if g.low else 5)
        else:
            g.grid('Paint 1', deck, rows, 12 if g.low else 20)

        for side in SIDES:
            g.grid('Paint 1', lambda u, v: self.side(stations(u, 1), v, side),
                   rows, 4 if g.low else 7)
            g.grid('Wheel wells', lambda u, v: (
                self.side(stations(u, 1), 1, side)[0] - side * .13 * v,
                self.opening(stations(u, 1)) - .012 * v,
                stations(u, 1),
            ), rows, 1)
            for axle in self.car.axles:
                arch = []
                for i in range(arch_res + 1):
                    z = axle - self.arch_span * math.cos(i * math.pi / arch_res)
                    x, y, _ = self.side(z, 1, side)
                    arch.append((x + side * .002, y + .006, z))
                g.pipe('Paint 2' if self.car.id == 'ember' else 'Paint 1', arch,
                       .013 if self.car.id == 'ember' else .010, sides=6)
                for z in (axle - self.arch_span - .033, axle + self.arch_span + .033):
                    x, _, _ = self.side(z, 1, side)
                    g.block('Wheel wells', (x - side * .12, .277, z), (.15, .21, .035))
            back, front = self.car.axles
            s0, s1 = back + self.arch_span + .025, front - self.arch_span - .025
            g.grid('Carbon', lambda u, v: self.side_at(
                lerp(s0, s1, u), lerp(self.sill - .014, self.sill + .043, v), side,
                .015 * math.sin(math.pi * u)), 16 if g.low else 28, 2)

        for front in (True, False):
            sign = 1 if front else -1
            z = sign * (end - .075)
            edge, _, _ = self.side(z, 0, 1)

            def fascia(u, v):
                x = (2 * v - 1) * edge
                z = self.edge_z(x, front)
                upper = self.top(x, z)
                base_y = .176 if self.car.id == 'sirocco' else .181
                return (
                    x * (1 - .066 * u**2),
                    lerp(upper, base_y + .045 * abs(2 * v - 1)**2, u),
                    z - sign * .028 * u**2,
                )
            g.grid('Paint 1', fascia, 5 if g.low else 8, 16 if g.low else 26)
        g.block('Wheel wells', (0, .204, 0), (self.car.width * .74, .06, self.car.length * .87), .02)

    def cabin(self):
        g, car = self.g, self.car
        front_base, front_top, rear_top, rear_base = car.cabin
        is_roadster = car.id == 'sirocco'
        is_hatch = car.id == 'rill'

        def cross_panel(a, b, crown, mat):
            def panel(u, v):
                q = 2 * v - 1
                bow = 1 - q*q
                return (q * lerp(a[0], b[0], u), lerp(a[1], b[1], u) + crown * bow,
                        lerp(a[2], b[2], u) + .027 * bow * (1 - u))
            g.grid(mat, panel, 6 if g.low else 12, 12 if g.low else 22)

        cross_panel(front_base, front_top, .009, 'Glass')
        g.pipe('Paint 1', [(front_top[0] * (2 * i / 20 - 1),
                            front_top[1] + .009 * (1 - (2 * i / 20 - 1)**2), front_top[2])
                           for i in range(21)], .014 if is_roadster else .023)
        if not is_roadster:
            cross_panel(front_top, rear_top, car.height - front_top[1], 'Paint 2' if is_hatch else 'Paint 1')
            cross_panel(rear_top, rear_base, .014, 'Glass')
            g.pipe('Paint 1' if not is_hatch else 'Paint 2',
                   [(rear_top[0] * (2 * i / 18 - 1), rear_top[1] + .013,
                     rear_top[2] - .009 * (1 - (2 * i / 18 - 1)**2)) for i in range(19)],
                   .022)
            if is_hatch:
                g.prism('Paint 2', [
                    (-.665, 1.366, -1.02), (.665, 1.366, -1.02),
                    (.624, 1.37, -1.175), (-.624, 1.37, -1.175),
                ], (0, -.031, 0))
                g.block('Brakelight', (0, 1.335, -1.167), (.43, .018, .02), .003)
        else:
            g.pipe('Paint 2', [(front_base[0] * (2 * i / 16 - 1), front_base[1],
                                front_base[2] + .027 * (1 - (2 * i / 16 - 1)**2))
                               for i in range(17)], .016)
            g.block('Interior', (0, .62, -.902), (1.34, .31, .08), .035)

        for side in SIDES:
            front_base_p, front_top_p, rear_top_p, rear_base_p = [
                (side * p[0], *p[1:]) for p in car.cabin
            ]
            g.pipe('Paint 2' if is_roadster else 'Paint 1', [front_base_p, front_top_p],
                   .021 if is_roadster else .032, sides=8)

            if is_roadster:
                def hoop_point(i):
                    angle = math.pi * i / 14
                    return (side * .365 + .149 * math.cos(angle), 1.012 + .166 * math.sin(angle), -.83)
                g.pipe('Paint 2', [hoop_point(i) for i in range(15)], .032, sides=10)
                g.grid('Paint 1', lambda u, v: (
                    side * .365 + (2 * v - 1) * lerp(.153, .229, u),
                    lerp(1.025, .783, u) - .092 * (2 * v - 1)**2,
                    lerp(-.82, -1.49, u),
                ), 14 if g.low else 25, 7 if g.low else 12)
                g.pipe('Paint 2', [self.side_at(z, y, side, .007)
                                   for z, y in [(.6,.745),(.53,.49),(.37,.234),(-.55,.234),(-.72,.35),(-.78,.72)]],
                       .009)
            else:
                g.pipe('Paint 1', [front_top_p, rear_top_p], .024)
                g.pipe('Paint 1', [rear_top_p, rear_base_p], .035 if is_hatch else .047)
                g.pipe('Paint 2', [front_base_p, rear_base_p], .012)
                sections = (.035, .51, .807, .955) if is_hatch else (.041, .70, .94)

                def window(u, v):
                    x0, y0, z0 = (lerp(a, b, u) for a, b in zip(front_base_p, rear_base_p))
                    x1, y1, z1 = (lerp(a, b, u) for a, b in zip(front_top_p, rear_top_p))
                    return lerp(x0, x1, v) + side * .005, lerp(y0, y1, v), lerp(z0, z1, v)

                for a, b in zip(sections, sections[1:]):
                    g.grid('Glass', lambda u, v: window(lerp(a, b, u), lerp(.046, .956, v)),
                           8 if g.low else 14, 3 if g.low else 5)
                for u in sections[1:-1]:
                    g.pipe('Paint 2', [window(u, 0), window(u + .015, 1)], .025 if is_hatch else .020)
                if is_hatch:
                    g.prism('Paint 1', [window(.94, 0), window(.958, 1), rear_top_p, rear_base_p],
                            (-side * .041, 0, 0))
                else:
                    g.prism('Paint 1', [window(.91, .04), window(.91, .97), rear_top_p, rear_base_p],
                            (-side * .039, 0, 0))
                door_back = -.86 if is_hatch else -.865
                g.pipe('Paint 2', [self.side_at(z, y, side, .004)
                                   for z, y in [(.78,.91 if is_hatch else .82),(.68,.69),
                                                (.60,.32),(.47,.251),
                                                (door_back + .18,.251),
                                                (door_back,.369),
                                                (door_back - .08,.83)]],
                       .006)
                if is_hatch:
                    g.pipe('Paint 2', [
                        self.side_at(z, y, side, .005)
                        for z, y in [(-.31,.913),(-.35,.66),(-.33,.25)]], .005)
            handle_z = -.64 if not is_hatch else -.17
            handle_y = .70 if is_hatch else .62
            handle = [self.side_at(z, y, side, .015) for z, y in [
                (handle_z - .074, handle_y - .01), (handle_z + .054, handle_y - .01),
                (handle_z + .075, handle_y + .013), (handle_z - .064, handle_y + .018)]]
            g.prism('Brightwork' if is_roadster else 'Paint 2', handle, (-side * .017, 0, 0))
            if is_hatch:
                g.prism('Paint 2', [
                    self.side_at(z, y, side, .017)
                    for z, y in [(-.795,.761),(-.687,.761),(-.676,.781),(-.781,.781)]],
                    (-side * .018, 0, 0))

            mirror_z = .54 if is_roadster else .66
            mirror_y = front_base[1] + (.109 if is_roadster else .089)
            mirror_x = self.car.width / 2 + .055
            g.pipe('Paint 2', [(side * (front_base[0] + .03), mirror_y - .07, mirror_z),
                               (side * mirror_x, mirror_y, mirror_z)], .029, sides=8)
            g.prism('Paint 2' if is_hatch else 'Paint 1', [
                (side * (mirror_x + dx), mirror_y + dy, mirror_z - .069)
                for dx, dy in [(-.093,-.032),(.085,-.035),(.128,.003),(.075,.054),(-.072,.044)]
            ], (-side * .012, -.002, .142))
            g.prism('Brightwork', [
                (side * (mirror_x + dx), mirror_y + dy, mirror_z - .074)
                for dx, dy in [(-.078,-.021),(.077,-.024),(.106,.005),(.062,.043),(-.063,.035)]
            ], (0, 0, .006))

        g.block('Interior', (0, .403, -.25), (1.26, .11, 1.47), .035)
        dash_y = .731 if is_roadster else .844 if is_hatch else .79
        dash_z = front_base[2] - .145
        g.block('Interior', (0, dash_y, dash_z), (1.40, .18, .27), .08)
        g.block('Paint 2', (-.35, dash_y + .087, dash_z - .066), (.29, .075, .144), .028)
        g.block('Carbon', (0, .562, -.125), (.176, .182, .91), .035)
        g.block('Brightwork', (0, .671, -.01), (.057, .083, .052), .022)
        for side in SIDES:
            seat_x = side * .348
            seat_y = .49 if is_roadster else .539
            g.block('Interior 3', (seat_x, seat_y, -.294), (.481, .155, .561), .070)
            g.prism('Interior', [
                (seat_x + x, seat_y + y, z)
                for x, y, z in [(-.213,.04,-.42),(.213,.04,-.42),
                                (.226,.265,-.635),(.163,.437,-.739),
                                (-.163,.437,-.739),(-.226,.265,-.635)]
            ], (0, 0, -.11))
            g.block('Interior 3', (seat_x, seat_y + .474, -.771), (.235, .152, .114), .05)
            for dx in (-.115, .115):
                g.pipe('Interior 3', [(seat_x+dx,seat_y+.076,-.41),
                                      (seat_x+dx,seat_y+.24,-.597),
                                      (seat_x+dx,seat_y+.411,-.726)], .011)
        if is_hatch:
            g.block('Interior', (0, .631, -1.055), (1.29, .17, .469), .067)
            g.block('Interior 3', (0, .816, -1.263), (1.31, .36, .128), .042)
        wheel_y = .845 if is_roadster else .948 if is_hatch else .871
        wheel_z = .247 if is_roadster else .394
        path = [(-.35 + .147 * math.cos(a), wheel_y + .148 * math.sin(a),
                 wheel_z + .047 * math.sin(a))
                for a in (i * TAU / (20 if g.low else 36) for i in range(20 if g.low else 36))]
        g.pipe('Interior', path, .019, sides=8, cyclic=True)
        for i in (0, 1, 2):
            target = path[int(i * len(path) / 3)]
            g.pipe('Wheel graphite', [(-.35, wheel_y, wheel_z), target], .022)
        g.block('Interior', (-.35, wheel_y, wheel_z - .007), (.12, .081, .037), .022)

    def trim(self):
        g, car = self.g, self.car

        def face(front, mat, xy, offset=.009, depth=.026):
            sign = 1 if front else -1
            contour = []
            for x, y in xy:
                z = self.edge_z(x, front)
                base_y = .176 if car.id == 'sirocco' else .181
                top = self.top(x, z)
                fraction = min(1, max(0, (top - y) / (top - base_y)))
                contour.append((x, y, z + sign * (offset - .025 * fraction**2)))
            g.prism(mat, contour, (0, 0, -sign * depth))

        def grille(front, outline, rows, width, y, slat_mat='Carbon'):
            face(front, 'Grille', outline)
            for i, (center, fraction) in enumerate(rows):
                a = width * fraction
                h = .014 if g.low else .010
                face(front, slat_mat, [(-a, y+center-h), (a, y+center-h),
                                      (a*.995, y+center+h), (-a*.995,y+center+h)], .018, .012)

        def hood_patch(side, mat, xz, offset=.008):
            contour = [(side*x, self.top(x,z) + offset, z) for x,z in xz]
            g.prism(mat, contour, (0, -.018, 0))

        if car.id == 'rill':
            grille(True, [(-.648,.306),(.648,.306),(.702,.463),(.596,.497),
                          (-.596,.497),(-.702,.463)],
                   [(-.06,.93),(-.025,.96),(.012,.99),(.049,.98),(.077,.89)], .642, .40)
            face(True, 'Paint 2', [(-.596,.493),(.596,.493),(.641,.562),(.508,.592),
                                   (-.508,.592),(-.641,.562)])
            face(True, 'Brightwork', [(-.48,.574),(.48,.574),(.51,.581),(-.51,.581)], .017, .016)
            for s in SIDES:
                face(True, 'Grille', [(s*x,y) for x,y in
                     [(.328,.506),(.638,.514),(.72,.585),(.565,.624),(.322,.588)]], .018)
                face(True, 'Headlight', [(s*x,y) for x,y in
                     [(.376,.552),(.616,.558),(.676,.594),(.609,.606),(.560,.581),(.371,.569)]], .028)
                for x in (.424, .501, .571):
                    face(True, 'Brightwork', [(s*v,y) for v,y in
                         [(x,.526),(x+.037,.527),(x+.049,.551),(x+.004,.547)]], .025)
                face(True, 'Paint 2', [(s*x,y) for x,y in
                     [(.60,.245),(.705,.258),(.747,.379),(.688,.368)]], .012)
                face(False, 'Grille', [(s*x,y) for x,y in
                     [(.398,.633),(.578,.646),(.643,.79),(.606,.866),
                      (.529,.873),(.517,.75),(.387,.735)]], .022)
                face(False, 'Brakelight', [(s*x,y) for x,y in
                     [(.404,.651),(.556,.668),(.609,.781),(.583,.850),
                      (.545,.850),(.556,.785),(.519,.698),(.396,.686)]], .036)
                face(False, 'Reverse', [(s*x,y) for x,y in
                     [(.417,.702),(.48,.709),(.501,.734),(.414,.728)]], .034)
                hood_patch(s, 'Paint 2', [(.46,.97),(.469,.982),(.49,1.87),(.474,1.923)], .004)
        elif car.id == 'sirocco':
            grille(True, [(-.51,.261),(.51,.261),(.608,.347),(.565,.455),
                          (-.565,.455),(-.608,.347)],
                   [(-.069,.88),(-.039,.96),(0,1),(.037,1),(.066,.95)], .55, .356)
            for s in SIDES:
                hood_patch(s, 'Grille', [(.35,1.87),(.47,1.99),(.595,1.923),(.737,1.52),
                                         (.647,1.41),(.49,1.53)], .018)
                for x, z, r in [(.508, 1.836, .068), (.605, 1.648, .078)]:
                    y = self.top(x, z) + .019
                    g.radial('Brightwork', (s*x,y,z), [(-.006,r),(.019,r),(.022,r-.009),
                                                      (.01,r-.016),(-.006,r-.013)], axis='y')
                    g.radial('Headlight', (s*x,y,z), [(-.009,r-.016),(.021,r-.016),(.029,r-.036)],
                             axis='y', closed=False)
                face(True, 'Carbon', [(s*x,y) for x,y in
                     [(.578,.225),(.735,.249),(.753,.341),(.661,.351)]], .018)
                face(True, 'Headlight', [(s*x,y) for x,y in
                     [(.654,.329),(.717,.345),(.711,.361),(.645,.348)]], .02)
                face(False, 'Grille', [(s*x,y) for x,y in
                     [(.172,.493),(.487,.508),(.633,.616),(.603,.651),(.434,.585),(.165,.546)]], .014)
                face(False, 'Brakelight', [(s*x,y) for x,y in
                     [(.184,.504),(.472,.522),(.612,.602),(.603,.626),(.456,.553),(.177,.526)]], .025)
                face(False, 'Reverse', [(s*x,y) for x,y in
                     [(.353,.458),(.45,.477),(.459,.496),(.352,.477)]], .025)
                for z in (.51, .43, .35):
                    g.prism('Grille', [self.side_at(a, b, s, .007) for a,b in
                        [(z-.043,.475),(z+.01,.492),(z+.084,.622),(z+.023,.611)]],
                        (-s*.012,0,0))
        else:
            grille(True, [(-.555,.225),(.555,.225),(.66,.346),(.532,.474),
                          (-.532,.474),(-.66,.346)],
                   [(-.084,.96),(-.05,1),(-.016,1),(.018,.98),(.051,.94),(.084,.82)], .591, .352)
            for s in SIDES:
                face(True, 'Grille', [(s*x,y) for x,y in
                     [(.373,.467),(.604,.482),(.732,.591),(.649,.641),(.441,.597)]], .027)
                face(True, 'Headlight', [(s*x,y) for x,y in
                     [(.397,.533),(.584,.546),(.682,.601),(.654,.62),(.549,.568),(.411,.558)]], .035)
                for x in (.455, .558):
                    face(True, 'Brightwork', [(s*v,y) for v,y in
                         [(x,.488),(x+.048,.495),(x+.076,.541),(x+.026,.534)]], .038)
                    face(True, 'Headlight', [(s*v,y) for v,y in
                         [(x+.012,.503),(x+.043,.508),(x+.059,.532),(x+.032,.528)]], .044)
                face(True, 'Grille', [(s*x,y) for x,y in
                     [(.555,.225),(.718,.259),(.754,.411),(.677,.425),(.612,.31)]], .016)
                face(False, 'Grille', [(s*x,y) for x,y in
                     [(.224,.541),(.613,.533),(.744,.648),(.684,.728),(.321,.724)]], .016)
                for i in range(3):
                    x = .33 + i * .107
                    face(False, 'Brakelight', [(s*v,y) for v,y in
                         [(x,.56),(x+.075,.571),(x+.165,.683),(x+.092,.693)]], .026)
                face(False, 'Reverse', [(s*x,y) for x,y in
                     [(.275,.523),(.389,.522),(.411,.542),(.29,.545)]], .021)
                hood_patch(s, 'Carbon', [(.25,1.19),(.525,1.201),(.476,1.463),(.295,1.501)])
                for i in range(5 if g.low else 7):
                    z = 1.236 + i * (.049 if g.low else .032)
                    hood_patch(s, 'Grille', [(.29,z),(.493-.12*i/7,z),(.476-.12*i/7,z+.018),
                                            (.291,z+.022)], .014)
            g.grid('Paint 1', lambda u, v: (
                (v * 2 - 1) * lerp(.687, .727, u),
                lerp(.791, .874, u) - .031 * abs(2*v-1)**2,
                lerp(-1.951, -2.168, u) + .08 * abs(2*v-1)**2,
            ), 4 if g.low else 7, 12 if g.low else 22)

        width = {'rill': .73, 'sirocco': .71, 'ember': .78}[car.id]
        for front in (True, False):
            sign = 1 if front else -1
            edge = self.half_length
            g.grid('Carbon', lambda u, v: (
                (v * 2 - 1) * width,
                .165 + .016 * abs(2*v-1)**2 + .026 * (1-u),
                sign * (edge - .195 + .177*u - .10 * abs(2*v-1)**2),
            ), 3 if g.low else 5, 12 if g.low else 20)

        face(False, 'Grille', [(-.69,.224),(.69,.224),(.67,.342),(.532,.392),
                               (-.532,.392),(-.67,.342)], .011)
        face(False, 'Paint 2', [(-.252,.378),(.252,.378),(.261,.495),(-.261,.495)], .018)
        face(False, 'Brightwork', [(-.198,.401),(.198,.401),(.198,.468),(-.198,.468)], .024)
        face(False, 'Carbon', [(-.161,.435),(.161,.435),(.161,.45),(-.161,.45)], .028)
        for s in SIDES:
            x, y, z = car.exhaust
            radius = .057 if car.id == 'rill' else .067 if car.id == 'sirocco' else .078
            g.radial('Brightwork', (s*x,y,z+.04), [
                (.048,radius*.9),(-.029,radius),(-.04,radius*.93),
                (-.04,radius*.75),(-.031,radius*.72),(.042,radius*.69),
            ], axis='z', segments=20 if g.low else 32)
            g.radial('Grille', (s*x,y,z+.021), [
                (.018,radius*.68),(-.011,radius*.68)], axis='z', closed=False, segments=20 if g.low else 32)
        for x in (-.43, -.22, .22, .43):
            g.prism('Carbon', [(x,.157,-self.half_length+.064),
                               (x,.251,-self.half_length+.061),
                               (x,.255,-self.half_length+.275),
                               (x,.174,-self.half_length+.316)], (.021,0,0))
        # A cast geometric emblem on the nose and deck uses original geometry.
        for front in (True, False):
            y = (.604 if car.id == 'rill' else .471 if car.id == 'sirocco' else .514) if front else (
                .759 if car.id == 'rill' else .567 if car.id == 'sirocco' else .666
            )
            face(front, 'Brightwork', [(-.061,y),(-.02,y+.032),(.059,y+.026),(.02,y-.017)], .014)
            face(front, 'Paint 2', [(-.031,y+.001),(-.009,y+.018),(.03,y+.016),(.008,y-.005)], .019)


def wheels(g):
    car = g.car
    r = car.tire_radius
    spoke_count = {'rill': 5, 'sirocco': 7, 'ember': 6}[car.id]
    rim = r * (.735 if car.id == 'sirocco' else .774)
    for front, axle, width in zip((False, True), car.axles, car.tire_width):
        w = width / 2
        segs = 32 if g.low else 48
        for s in SIDES:
            name = ('WheelFront' if front else 'WheelRear') + ('L' if s < 0 else 'R')
            center = (s * (car.width / 2 - w - .009), r, axle)
            g.pivots[name] = center
            g.radial('Rubber', center, [
                (-w*.71,r*.751),(-w*.96,r*.856),(-w,r*.935),(-w*.87,r*.986),
                (-w*.66,r),(-w*.15,r),(w*.15,r),(w*.66,r),(w*.87,r*.986),
                (w,r*.935),(w*.96,r*.856),(w*.71,r*.751),
            ], parent=name, segments=segs)
            if not g.low:
                for lane in (-.43, 0, .43):
                    g.radial('Wheel wells', center, [(w*lane-.003,r+.0005),
                                                    (w*lane+.003,r+.0005)],
                             parent=name, segments=segs)
            g.radial('Wheel graphite', center, [
                (-s*w*.69,rim*.873),(-s*w*.7,rim), (s*w*.79,rim),
                (s*w*.79,rim*.948),(-s*w*.49,rim*.866),
            ], parent=name, segments=segs)
            g.radial('Rim2', center, [
                (s*w*.72,rim*.971),(s*w*.82,rim*1.004),(s*w*.93,rim*1.004),
                (s*w*.96,rim*.975),(s*w*.90,rim*.932),(s*w*.76,rim*.921),
            ], parent=name, segments=segs)
            g.radial('Rotor', center, [(s*w*.13,rim*.9), (s*w*.26,rim*.9),
                                      (s*w*.265,rim*.858)], parent=name,
                     closed=False, segments=segs)

            def local(depth, radius, angle):
                return (center[0] + s*w*depth, r + radius*math.sin(angle),
                        axle + radius*math.cos(angle))

            for index in range(spoke_count):
                angle = s * index * TAU / spoke_count
                if car.id == 'rill':
                    spokes = [
                        [(0,.09,.19),(.32,.18,.2),(.76,.96,.07),(.85,.95,-.025),
                         (.61,.48,-.073),(.36,.18,-.18)],
                        [(0,.34,-.026),(.66,.95,-.158),(.77,.96,-.24),(.33,.35,-.128)],
                    ]
                elif car.id == 'sirocco':
                    spokes = [[(.31,.13,-.19),(.35,.38,-.24),(.78,.94,-.245),(.86,.97,-.155),
                               (.53,.60,-.03),(.36,.20,.15)]]
                else:
                    spokes = [[(.31,.16,-.274),(.54,.56,-.135),(.83,.96,-.110),(.87,.96,.097),
                               (.56,.58,.175),(.39,.17,.26)]]
                for design in spokes:
                    contour = [local(depth + .14, rim*ratio, angle + s*offset)
                               for depth, ratio, offset in design]
                    g.prism('Wheel graphite' if car.id == 'ember' else 'Rim2',
                            contour, (-s*.012,0,0), name)
                if car.id == 'ember':
                    g.prism('Rim2', [
                        local(depth, rim*ratio, angle + s*offset)
                        for depth,ratio,offset in
                        [(.63,.64,-.066),(.98,.942,-.067),(.98,.935,.024),(.63,.64,.045)]
                    ], (-s*.006,0,0), name)
                if not g.low:
                    for offset in (-.17,.10):
                        for scale in (.73,.81):
                            g.radial('Grille', local(.28,rim*scale,angle+offset),
                                     [(0,.004), (s*.0015,.004)], parent=name,
                                     closed=False, segments=7)

            g.radial('Wheel graphite', center, [
                (s*w*.43,rim*.276),(s*w*.63,rim*.29),(s*w*.82,rim*.257),
                (s*w*.91,rim*.218),
            ], parent=name, closed=False, segments=segs)
            g.radial('Brightwork', center, [(s*w*.9,rim*.119),(s*w*.99,rim*.106)],
                     parent=name, closed=False, segments=segs)
            if not g.low:
                for i in range(5):
                    g.radial('Brightwork', local(.90,rim*.184,i*TAU/5),
                             [(0,.010),(s*.004,.009)], parent=name, closed=False, segments=6)
            angle = -.30 if front else .23
            p0 = local(.32, rim*.827, angle-.28)
            p1 = local(.39, rim*.882, angle)
            p2 = local(.32, rim*.827, angle+.27)
            g.pipe('Caliper', [p0,p1,p2], .037 if car.id == 'ember' else .03, sides=8, parent=name)


def build(car, low):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    g = Geometry(car, low)
    body = Body(g)
    body.skin()
    body.cabin()
    body.trim()
    wheels(g)
    info = g.export()
    print(car.name, info)
    return info


if __name__ == '__main__':
    manifest = {
        'author': 'APEX RUSH project',
        'license': 'CC0-1.0',
        'source': 'scripts/build-phase5-road-cars.py',
        'description': 'Original geometry and materials with four independent wheel pivots and fixed brake calipers. Contains no imported geometry, texture dependencies or existing manufacturer marks.',
        'coordinateSystem': 'Meters, +X right, +Y up, +Z front',
        'vehicles': [],
        'assets': [],
    }
    for car in CARS:
        assets = [build(car, low) for low in (False, True)]
        manifest['assets'].extend(assets)
        manifest['vehicles'].append({
            'id': car.id,
            'name': car.name,
            'description': car.description,
            'nominalLengthWidthHeightM': [car.length, car.width, car.height],
            'wheelbaseM': round(car.axles[1] - car.axles[0], 3),
            'wheelRadiusM': car.tire_radius,
            'exhaust': car.exhaust,
            'camera': {'bonnet': car.bonnet, 'cockpit': car.cockpit},
            'files': [asset['file'] for asset in assets],
        })
    (ROOT / 'public' / 'licenses' / 'phase5-road-cars.json').write_text(
        json.dumps(manifest, indent=2) + '\n', encoding='utf-8'
    )
