"""Build the original Phase 5 GT vehicles and their race meshes using Blender 4.3+.

Run from the repository root with:
    blender -b --factory-startup --python scripts/build-phase5-gt-cars.py

All dimensions use x/right, y/up, z/front in meters before Blender conversion.
"""
import hashlib
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import vehicle_primitives as primitives
from vehicle_primitives import box, disk, material, mesh, patch, point, torus, tube


@dataclass(frozen=True)
class Coupe:
    id: str
    name: str
    color: str
    metal: tuple
    textile: tuple
    stations: tuple
    cabin_front: tuple
    roof_front: tuple
    roof_rear: tuple
    cabin_rear: tuple
    belt: float
    roof_crown: float
    front_axle: float
    rear_axle: float
    tire_radius: float
    wheel_track: tuple
    tire_width: tuple
    rocker: float
    flank_tuck: float
    fender_profile: float
    shoulder_power: float
    cockpit: tuple
    bonnet: tuple
    exhaust: tuple
    coachwork: str


# Longitudinal sections contain z, outside half-width, center deck and shoulder height.
ARGENT = Coupe(
    'argent', 'Aurel Argent C', '#596773', (.100, .135, .171), (.20, .135, .078),
    ((-2.245,.861,.708,.657),(-2.13,.923,.731,.722),(-1.73,.947,.766,.799),
     (-1.34,.952,.790,.837),(-.96,.932,.812,.816),(-.53,.914,.831,.795),
     (.01,.903,.831,.786),(.60,.902,.829,.791),(1.12,.931,.795,.820),
     (1.42,.946,.763,.824),(1.79,.938,.719,.769),(2.09,.898,.671,.712),
     (2.275,.826,.619,.659)),
    (.779,.726),(.151,.621,1.316),(-.636,.602,1.304),(-1.621,.762),.785,.032,
    1.402,-1.354,.349,(.818,.824),(.205,.222),.181,.111,2.10,3.4,
    (-.36,1.12,-.25),(0,.918,1.12),(.65,.276,-2.291),
    'Rounded AWD fastback with satin brightwork, sloping full-width hatch glass and twin front light blades.',
)
TEMPEST = Coupe(
    'tempest', 'Velora Tempest R', '#d0d64d', (.630, .674, .074), (.165, .184, .075),
    ((-2.145,.865,.706,.680),(-2.035,.919,.733,.730),(-1.66,.969,.750,.798),
     (-1.31,.966,.764,.832),(-.91,.944,.781,.788),(-.61,.895,.787,.779),
     (-.09,.895,.788,.779),(.56,.896,.794,.783),(1.01,.938,.781,.787),
     (1.32,.966,.759,.824),(1.66,.963,.724,.791),(1.96,.916,.681,.717),
     (2.170,.852,.653,.688)),
    (.773,.736),(.332,.653,1.236),(-.716,.649,1.234),(-1.355,.755),.775,.020,
    1.323,-1.311,.349,(.835,.841),(.196,.205),.192,.071,2.58,5.5,
    (-.35,1.065,-.19),(0,.867,1.10),(.61,.253,-2.199),
    'Squared rally-derived coupe with chamfered wheel flares, upright glass, a vented hood and a deck-mounted foil.',
)
PEREGRINE = Coupe(
    'peregrine', 'Novara Peregrine RR', '#a73851', (.387, .037, .082), (.192, .079, .109),
    ((-2.244,.883,.695,.688),(-2.10,.952,.740,.737),(-1.72,.986,.776,.801),
     (-1.354,.989,.803,.835),(-.97,.968,.777,.819),(-.57,.936,.752,.747),
     (-.12,.904,.756,.702),(.44,.907,.760,.719),(1.01,.947,.727,.791),
     (1.385,.979,.695,.823),(1.76,.977,.620,.749),(2.08,.906,.534,.643),
     (2.250,.821,.486,.592)),
    (.975,.721),(.426,.563,1.171),(-.427,.545,1.160),(-1.236,.706),.726,.029,
    1.389,-1.405,.356,(.837,.852),(.225,.255),.151,.157,2.14,4.2,
    (-.34,1.025,.02),(0,.805,1.22),(.31,.438,-2.279),
    'Low mid-engine track body with bowed front fenders, cooling channels, an elevated aerofoil and a deep diffuser.',
)


def lerp(a, b, amount):
    return a + (b - a) * amount


def profile(car, z):
    for i, (a, b) in enumerate(zip(car.stations, car.stations[1:])):
        if a[0] <= z <= b[0]:
            before = car.stations[max(0, i-1)]
            after = car.stations[min(len(car.stations)-1, i+2)]
            length = b[0] - a[0]
            t = (z - a[0]) / length
            return tuple(
                lerp(a[k], b[k], t*t*(3-2*t))
                + length * t * (1-t) * ((1-t)*(b[k]-before[k])/(b[0]-before[0])
                                         - t*(after[k]-a[k])/(after[0]-a[0]))
                for k in (1, 2, 3)
            )
    return car.stations[0 if z < 0 else -1][1:]


def deck(car, x, z):
    width, hood, shoulder = profile(car, z)
    aspect = min(1, abs(x)/width)
    return lerp(hood, shoulder, aspect**car.shoulder_power) + .011*math.sin(math.pi*aspect)


def arch(car, axle, z):
    longitudinal = .390 if car is ARGENT else .393 if car is TEMPEST else .407
    vertical = car.tire_radius + .033
    angle = abs(z-axle)/longitudinal
    if angle >= 1.09:
        return car.rocker
    if angle >= .98:
        return lerp(car.tire_radius + vertical*(1-.98**car.fender_profile)**(1/car.fender_profile),
                    car.rocker, (angle-.98)/.11)
    return car.tire_radius + vertical*(1-angle**car.fender_profile)**(1/car.fender_profile)


def flank(car, z, v, side):
    width, _, shoulder = profile(car, z)
    edge = max(arch(car, car.front_axle, z), arch(car, car.rear_axle, z))
    wheel_open = (edge - car.rocker) / (car.tire_radius*2-car.rocker)
    scallop = .093*math.exp(-((z+.43)/.51)**2) if car is PEREGRINE else 0
    shape = math.sin(v*math.pi*.89) if car is not TEMPEST else v*.86
    tuck = (car.flank_tuck+scallop)*shape*(1-min(1, wheel_open)*.69)
    return (side*(width-tuck), lerp(shoulder, min(shoulder-.015, edge), v), z)


def sill_width(car, z):
    front_z, front_x = car.cabin_front
    rear_z, rear_x = car.cabin_rear
    amount = (z - rear_z)/(front_z - rear_z)
    return lerp(rear_x, front_x, amount) + math.sin(math.pi*amount)*(car.belt-(front_x+rear_x)/2)


def sample_path(keypoints, count):
    """Resample trim curves with more geometry on long spans."""
    points = [keypoints[0]]
    for start, end in zip(keypoints, keypoints[1:]):
        steps = max(1, math.ceil(math.dist(start, end)*count))
        points.extend(tuple(lerp(a,b,i/steps) for a,b in zip(start,end)) for i in range(1,steps+1))
    return points


def panel(name, points, mat):
    return mesh(name, points, [tuple(range(len(points)))], mat, smooth=False)


def loft(name, rows, mat):
    columns = len(rows[0])
    vertices = [vertex for row in rows for vertex in row]
    faces = [(i*columns+j,(i+1)*columns+j,(i+1)*columns+j+1,i*columns+j+1)
             for i in range(len(rows)-1) for j in range(columns-1)]
    return mesh(name, vertices, faces, mat)


def shell(car, low, m):
    rear, front = car.stations[0][0], car.stations[-1][0]
    cowl, hatch = car.cabin_front[0], car.cabin_rear[0]
    subdivisions = 17 if low else 28
    breadth = 14 if low else 24
    for start, end, label in ((rear,hatch,'Rear deck'),(cowl,front,'Formed hood')):
        patch(label, lambda u,v: ((x := (2*v-1)*profile(car,z := lerp(start,end,u))[0]), deck(car,x,z), z),
              max(4,round((end-start)*subdivisions)), breadth, m['paint'])
    arch_steps = 28 if low else 46
    flank_steps = 5 if low else 10
    zs = {lerp(rear,front,i/round((front-rear)*subdivisions)) for i in range(round((front-rear)*subdivisions)+1)}
    for axle in (car.front_axle, car.rear_axle):
        zs.update(axle + .449*math.cos(math.pi*j/arch_steps) for j in range(arch_steps+1))
    zs = sorted(z for z in zs if rear <= z <= front)
    for side in (-1, 1):
        patch('Outer rear haunch and belt',
              lambda u,v: ((x := side*lerp(sill_width(car,z := lerp(hatch,cowl,u)),profile(car,z)[0],v)),deck(car,x,z),z),
              round((cowl-hatch)*subdivisions), breadth//3, m['paint'])
        loft('Formed side sheet', [[flank(car,z,i/flank_steps,side) for i in range(flank_steps+1)]
                                   for z in zs], m['paint'])
        for axle in (car.front_axle, car.rear_axle):
            edge = [flank(car,z,1,side) for z in zs if abs(z-axle) <= .429]
            tube('Rolled fender return', edge, .010 if car is not TEMPEST else .013,
                 m['paint'] if car is not TEMPEST else m['flare'])
            loft('Wheel well liner', [[(x-side*d,y-.006,z) for d in (.005,.065,.17)] for x,y,z in edge], m['black'])
        rocker_points = [(x+side*.008,y+.012,z) for z in sorted((car.rear_axle+.44,-.59,.0,.55,car.front_axle-.44))
                         for x,y,_ in [flank(car,z,.965,side)]]
        tube('Rocker guard',rocker_points,.027 if car is PEREGRINE else .019,m['carbon'])
        door = [(.826,.17),(.83,.44),(.75,.78),(.57,.92),(-.64,.92),(-.88,.77),(-.944,.35),(-.954,.08)]
        if car is PEREGRINE:
            door = [(.90,.16),(.83,.51),(.70,.83),(.54,.91),(-.58,.91),(-.79,.73),(-.86,.28),(-.86,.08)]
        side_line('Door shut line',car,side,door,.004,m['black'],low)
        latch = flank(car,-.675,.18,side)
        box('Flush door latch',(.018,.028,.123),(latch[0]+side*.007,latch[1],latch[2]),m['bright'],.009)
    box('Flat undertray',(1.45,.050,front-rear-.18),(0,car.rocker+.012,(front+rear)/2),m['carbon'],.023)
    for end, direction in ((rear,-1),(front,1)):
        def bumper(u,v):
            width = profile(car,end)[0]
            x = (2*v-1)*lerp(width-.064,width,u)
            y = lerp(car.rocker,deck(car,x,end),u)
            z = end + direction*.016*math.sin(math.pi*u)*(1-abs(2*v-1)**2)
            return x,y,z
        patch('Formed bumper cover',bumper,8 if low else 15,breadth,m['paint'])


def mark_deck(name, car, side, path, radius, mat, low):
    points = [(side*x, deck(car,x,z)+.006, z) for x,z in sample_path(path,11 if low else 19)]
    tube(name, points, radius, mat)


def side_line(name, car, side, path, radius, mat, low):
    points = [(x+side*.006,y,z) for z,v in sample_path(path,12 if low else 23)
              for x,y,_ in [flank(car,z,v,side)]]
    tube(name, points, radius, mat)


def roof_outline(car, z, side):
    front_z, front_x = car.cabin_front
    rear_z, rear_x = car.cabin_rear
    fz, fx, fy = car.roof_front
    rz, rx, ry = car.roof_rear
    if z > fz:
        u = (z-fz)/(front_z-fz)
        return side*lerp(fx,front_x,u), lerp(fy,deck(car,front_x,front_z),u), z
    if z < rz:
        u = (rz-z)/(rz-rear_z)
        return side*lerp(rx,rear_x,u), lerp(ry,deck(car,rear_x,rear_z),u), z
    u = (z-rz)/(fz-rz)
    return side*lerp(rx,fx,u), lerp(ry,fy,u), z


def canopy(car, low, m):
    front, rear = car.cabin_front[0], car.cabin_rear[0]
    roof_front, roof_rear = car.roof_front[0], car.roof_rear[0]
    count = 12 if low else 22
    crown = car.roof_crown

    def upper_surface(u,v,start,end):
        width,y,z = roof_outline(car,lerp(start,end,u),1)
        crown_scale = 1
        if start == roof_front:
            crown_scale = 1-u
        if start == rear:
            crown_scale = u
        if start == roof_front or start == rear:
            deck_edge = end if start == roof_front else start
            tip_width = car.cabin_front[1] if start == roof_front else car.cabin_rear[1]
            deck_shape = deck(car,(2*v-1)*tip_width,deck_edge) - deck(car,tip_width,deck_edge)
            y += (1-crown_scale)*deck_shape
        return (2*v-1)*width, y+crown*crown_scale*math.sin(math.pi*v), z

    patch('Stamped roof',lambda u,v: upper_surface(u,v,roof_rear,roof_front),count,count,m['paint'])
    patch('Acoustic windshield',lambda u,v: upper_surface(u,v,roof_front,front),count,count,m['glass'])
    patch('Sloped hatch glazing',lambda u,v: upper_surface(u,v,rear,roof_rear),count,count,m['glass'])
    for side in (-1,1):
        rail_points = [roof_outline(car,z,side) for z in (rear,roof_rear,roof_front,front)]
        tube('Roof rail and window posts',sample_path(rail_points,count),.024 if car is not TEMPEST else .027,m['paint'])
        tube('Windshield and quarter gasket',[(x+side*.013,y+.005,z) for x,y,z in rail_points],.009,m['black'])

        def window(u,v):
            z = lerp(rear+.022,front-.023,u)
            wx,wy,_ = roof_outline(car,z,side)
            fx = side*sill_width(car,z)
            bottom = deck(car,fx,z)
            return lerp(fx,wx,v)+side*.003,lerp(bottom,wy,v),z

        for a,b in ((rear+.022,roof_rear),(roof_rear,roof_front),(roof_front,front-.023)):
            patch('Framed side glass',lambda u,v: window((lerp(a,b,u)-rear-.022)/(front-rear-.045),v),count,5 if low else 9,m['glass'])
        trim_mat = m['bright'] if car is ARGENT else m['black']
        tube('Belt trim',[window(i/(count*2),.028) for i in range(count*2+1)],.011,trim_mat)
        divider = .36 if car is ARGENT else .31 if car is TEMPEST else .27
        tube('Rear window divider',[window(divider,.035),window(divider-.044,.98)],.021 if car is TEMPEST else .015,m['black'])
        mirror_z = front-.22
        mirror_x, mirror_y, _ = window(.875,.15)
        pod_width = .138 if car is ARGENT else .148 if car is TEMPEST else .112
        pod_x = side*(.942-pod_width/2 if car is ARGENT else .963-pod_width/2 if car is TEMPEST else .971-pod_width/2)
        tube('Mirror stalk',[(mirror_x,mirror_y+.014,mirror_z),(pod_x,mirror_y+.06,mirror_z+.068)],.016,m['black'])
        box('Mirror pod',(pod_width,.066,.152),(pod_x,mirror_y+.061,mirror_z+.065),m['paint'],.033)
        box('Mirror glass',(pod_width*.77,.039,.012),(pod_x,mirror_y+.06,mirror_z-.012),m['bright'],.013)
    for z in (front, roof_front, roof_rear, rear):
        x,y,_ = roof_outline(car,z,1)
        points = [(lerp(-x,x,i/count),y+crown*math.sin(math.pi*i/count) if z in (roof_front,roof_rear)
                   else deck(car,lerp(-x,x,i/count),z)+.005,z) for i in range(count+1)]
        tube('Bonded glazing seal',points,.009,m['black'])


def cockpit(car, low, m):
    driver_x, eye, seat_z = car.cockpit
    screen = car.cabin_front[0]
    trim = m['bright'] if car is ARGENT else m['carbon']
    cowl_y = deck(car,0,screen)-.046
    box('Cabin tub',(1.38,.075,1.45),(0,.383,seat_z-.11),m['interior'],.045)
    box('Padded dashboard',(1.39,.184,.277),(0,cowl_y,screen-.105),m['interior'],.067)
    box('Dashboard accent',(1.19,.014,.018),(0,cowl_y+.020,screen-.245),trim,.006)
    box('Instrument hood',(.375,.101,.143),(driver_x,cowl_y+.106,screen-.169),m['interior'],.038)
    box('Instrument face',(.307,.059,.019),(driver_x,cowl_y+.103,screen-.245),m['black'],.014)
    box('Instrument tachometer',(.235,.011,.009),(driver_x,cowl_y+.113,screen-.256),m['display'],.002)
    box('Centre console',(.201,.228,.802),(0,.558,seat_z+.22),trim,.038)
    box('Gear selector',(.059,.058,.092),(0,.699,seat_z+.35),m['interior'],.015)
    for side in (-1, 1):
        x = side*abs(driver_x)
        seat_width = .425 if car is ARGENT else .397
        box('Seat cushion',(seat_width,.109,.459),(x,.532,seat_z-.103),m['interior'],.048)
        back = box('Seat backrest',(seat_width,.473,.111),(x,eye-.302,seat_z-.355),m['interior'],.047)
        back.rotation_euler.x = math.radians(11)
        box('Seat insert',(seat_width*.74,.285,.065),(x,eye-.275,seat_z-.314),m['textile'],.026)
        box('Head rest',(seat_width*.59,.149,.102),(x,eye-.039,seat_z-.327),m['interior'],.033)
        box('Inner door trim',(.058,.209,1.13),(side*.705,.682,seat_z-.01),m['interior'],.029)
        if car is not ARGENT:
            for x_bias in (-.072,.072):
                tube('Harness strap',[(x+x_bias,eye-.095,seat_z-.281),(x+x_bias,eye-.39,seat_z-.267),
                                      (x+x_bias,eye-.47,seat_z-.196)],.012,m['harness'])
            tube('Rear cage hoop',[(side*.66,.553,seat_z-.66),(side*.572,eye+.045,seat_z-.61),
                                  (side*.45,eye+.088,seat_z-.60),(0,eye+.099,seat_z-.60)],.022,trim)
    wheel_y, wheel_z = cowl_y+.084, screen-.336
    radius = .147 if car is ARGENT else .136
    segments = 26 if low else 42
    wheel_loop = [(driver_x+radius*math.sin(i*math.tau/segments),wheel_y+radius*math.cos(i*math.tau/segments),
                   wheel_z+.19*radius*math.cos(i*math.tau/segments)) for i in range(segments)]
    tube('Steering wheel rim',wheel_loop,.017,m['interior'],cyclic=True)
    for angle in (math.pi*.5,math.pi,math.pi*1.5):
        tube('Steering wheel spoke',[(driver_x,wheel_y,wheel_z-.009),(driver_x+.135*math.sin(angle),
                                     wheel_y+.135*math.cos(angle),wheel_z+.024*math.cos(angle))],.013,trim)
    box('Steering boss',(.125,.077,.046),(driver_x,wheel_y,wheel_z-.017),m['interior'],.018)


def fascia_z(car, side, x):
    station = car.stations[-1] if side > 0 else car.stations[0]
    return station[0] + side*(.028-.011*(abs(x)/station[1])**2)


def fascia(name, car, direction, points, mat, lift=0):
    return panel(name,[(x,y,fascia_z(car,direction,x)+direction*lift) for x,y in points],mat)


def fascia_line(name, car, direction, points, radius, mat, low, lift=.004):
    points = sample_path(points,13 if low else 25)
    return tube(name,[(x,y,fascia_z(car,direction,x)+direction*lift) for x,y in points],radius,mat)


def symmetric(points, side):
    return [(side*x,y) for x,y in points]


def deck_panel(name,car,side,path,mat,lift=.013):
    return panel(name,[(side*x,deck(car,x,z)+lift,z) for x,z in path],mat)


def exhaust_ports(car, radius, m):
    for side in (-1,1):
        x,y,z = car.exhaust
        disk('Exhaust outer sleeve',(side*x,y,z+.037),radius,.064,m['bright']).rotation_euler=(math.pi/2,0,0)
        disk('Sooted exhaust mouth',(side*x,y,z+.004),radius*.75,.008,m['black']).rotation_euler=(math.pi/2,0,0)


def splitter(name, car, width, body_y, depth, m):
    z_center = car.stations[-1][0]-.045
    shape = [(-width,body_y,z_center-.115),(-width*.93,body_y,z_center+.076),
             (-width*.54,body_y,z_center+depth),(width*.54,body_y,z_center+depth),
             (width*.93,body_y,z_center+.076),(width,body_y,z_center-.115)]
    plate(name,shape,.032,m['carbon'])


def plate(name, shape, thickness, mat, parent=None, lateral=False):
    coords = [(x+thickness if lateral else x,y if lateral else y-thickness,z) for x,y,z in shape]
    n = len(shape)
    faces = [tuple(range(n)),tuple(range(n,2*n))[::-1]]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    return mesh(name,[*shape,*coords],faces,mat,smooth=False,parent=parent)


def argent_details(car,low,m):
    front = car.stations[-1][0]
    rear = car.stations[0][0]
    grille = [(-.53,.531),(-.40,.587),(.40,.587),(.53,.531),(.459,.331),(-.459,.331)]
    fascia('Polished grille surround',car,1,grille,m['bright'])
    fascia('Shield grille recess',car,1,[(x*.946,.455+(y-.455)*.86) for x,y in grille],m['black'],.004)
    for i in range(5):
        y = .366+i*.039
        width = .451+.045*math.sin(i*math.pi/7)
        fascia_line('Brushed grille bar',car,1,[(-width,y),(0,y-.009),(width,y)],.006,m['bright'],low,.008)
    fascia('Tail garnish recess',car,-1,[(-.812,.601),(-.764,.456),(.764,.456),(.812,.601)],m['black'])
    fascia_line('Continuous rear LED',car,-1,[(-.801,.592),(-.62,.558),(.62,.558),(.801,.592)],.011,m['brake'],low,.007)
    fascia_line('Lower trunk brightwork',car,-1,[(-.55,.474),(0,.474),(.55,.474)],.006,m['bright'],low,.005)
    for side in (-1,1):
        deck_panel('Swept smoked headlamp housing',car,side,[(.474,2.267),(.752,2.252),(.855,2.10),(.835,1.946),(.707,2.028)],m['black'],.015)
        for offset in (0,.054):
            mark_deck('Twin swept headlamp blade',car,side,[(.538,2.251-offset),(.693,2.23-offset),(.825,2.086-offset)],.010,m['lamp'],low)
        fascia('Front corner duct',car,1,symmetric([(.532,.369),(.777,.424),(.758,.283),(.532,.29)],side),m['black'])
        fascia_line('Corner duct brightwork',car,1,symmetric([(.552,.36),(.756,.389)],side),.007,m['bright'],low,.008)
        fascia('Rear stop segment',car,-1,symmetric([(.645,.545),(.786,.569),(.776,.519),(.643,.508)],side),m['brake'],.007)
        fascia('Reverse lens',car,-1,symmetric([(.45,.512),(.537,.512),(.537,.489),(.45,.489)],side),m['reverse'],.007)
        mark_deck('Bonnet closure',car,side,[(.517,.798),(.59,1.308),(.532,1.93),(.444,2.204)],.004,m['black'],low)
        side_line('Satin rocker garnish',car,side,[(-.887,.819),(-.6,.827),(.611,.823),(.952,.749)],.007,m['bright'],low)
        tube('Bumper exhaust inset',[(side*.56,.222,rear-.023),(side*.654,.197,rear-.021),
                                     (side*.743,.229,rear-.019)],.010,m['bright'])
    exhaust_ports(car,.058,m)
    splitter('Tapered front underlip',car,.79,.211,.066,m)
    box('Rear lower valance',(1.475,.104,.14),(0,.238,rear+.028),m['carbon'],.034)
    box('Aurel bonnet badge',(.069,.009,.033),(0,deck(car,0,front-.10)+.009,front-.10),m['bright'],.006)
    fascia_line('Latch trim',car,-1,[(-.053,.636),(0,.612),(.053,.636)],.007,m['bright'],low,.005)


def tempest_details(car,low,m):
    rear,front = car.stations[0][0],car.stations[-1][0]
    fascia('Main brake duct recess',car,1,[(-.53,.378),(-.491,.283),(.491,.283),(.53,.378)],m['black'])
    fascia('Main intercooler recess',car,1,[(-.408,.472),(-.334,.618),(.334,.618),(.408,.472)],m['black'])
    for i in range(-4,5):
        x = i*.076
        fascia_line('Intercooler vertical slat',car,1,[(x,.487),(x,.59)],.0065,m['flare'],low,.005)
    fascia('Black rear lighting panel',car,-1,[(-.801,.636),(-.769,.451),(.769,.451),(.801,.636)],m['black'])
    for side in (-1,1):
        fascia('Block front headlight basin',car,1,symmetric([(.449,.502),(.467,.649),(.788,.663),(.816,.512)],side),m['black'])
        for x in (.535,.693):
            fascia('Rectangular headlight optics',car,1,symmetric([(x-.065,.547),(x-.065,.625),(x+.065,.625),(x+.07,.552)],side),m['lens'],.007)
            fascia_line('Squared DRL bracket',car,1,symmetric([(x-.056,.605),(x-.056,.555),(x+.056,.555)],side),.010,m['lamp'],low,.013)
        fascia('Corner brake duct',car,1,symmetric([(.572,.339),(.601,.443),(.771,.458),(.748,.338)],side),m['black'])
        for y in (.361,.39,.419):
            fascia_line('Corner duct fin',car,1,symmetric([(.618,y),(.742,y+.01)],side),.006,m['flare'],low,.004)
        for offset in (0,.051):
            fascia_line('Stacked rear stop segments',car,-1,symmetric([(.424,.588-offset),(.662,.588-offset),(.76,.616-offset)],side),.013,m['brake'],low,.010)
        fascia('Reverse lens',car,-1,symmetric([(.70,.479),(.759,.479),(.767,.515),(.71,.515)],side),m['reverse'],.010)
        scoop = [(.205,1.32),(.465,1.417),(.425,1.814),(.222,1.825)]
        deck_panel('Pressed bonnet vent',car,side,scoop,m['black'],.016)
        mark_deck('Bonnet vent edging',car,side,[*scoop,scoop[0]],.009,m['flare'],low)
        for i in range(5):
            z = 1.45+i*.075
            x = .428-.005*i
            tube('Bonnet heat extractor slat',[(side*a,deck(car,a,z)+.025,z) for a in (.229,.327,x)],.010,m['flare'])
        for axle in (car.rear_axle,car.front_axle):
            coords = [flank(car,axle+dz,v,side) for dz,v in [(-.437,.86),(-.34,.5),(-.238,.24),(0,.12),(.243,.25),(.36,.52),(.43,.88)]]
            tube('Chamfered fender shoulder',[(x+side*.002,y,z) for x,y,z in coords],.014,m['paint'])
        box('Rear wheel stone guard',(.235,.14,.024),(side*.822,.215,car.rear_axle-.374),m['black'],.015)
        box('Rear airfoil upright',(.069,.189,.145),(side*.537,.785,rear+.21),m['flare'],.019)
    tube('Woven tow loop',[(x,.271+.04*math.sin(i*math.tau/18),front+.053)
                          for i in range(18) for x in [.342+.034*math.cos(i*math.tau/18)]],.010,m['harness'],cyclic=True)
    patch('Flat rally aerofoil',lambda u,v:((2*v-1)*lerp(.828,.791,u),.889-.019*u+.012*abs(2*v-1)**3,
          rear+.309-.262*u+.058*abs(2*v-1)**3),5,18 if low else 28,m['paint'])
    for side in (-1,1):
        p = side*.809
        plate('Stamped rear wing end cap',[(p,.846,rear+.05),(p,.906,rear+.07),(p,.929,rear+.332),
              (p,.905,rear+.372),(p,.859,rear+.341)],side*.020,m['flare'],lateral=True)
    splitter('Wide rally air dam',car,.865,.220,.095,m)
    box('Rally lower valance',(1.405,.113,.13),(0,.247,rear+.036),m['carbon'],.022)
    exhaust_ports(car,.064,m)


def peregrine_details(car,low,m):
    rear,front = car.stations[0][0],car.stations[-1][0]
    fascia('Wide cooling intake',car,1,[(-.492,.392),(-.348,.437),(.348,.437),(.492,.392),(.425,.211),(-.425,.211)],m['black'])
    fascia('Rear transaxle grille',car,-1,[(-.739,.59),(.739,.59),(.865,.427),(.676,.267),(-.676,.267),(-.865,.427)],m['black'])
    for i in range(5):
        y = .31+i*.052
        fascia_line('Engine evacuation vane',car,-1,[(-.628,y),(.628,y)],.007,m['carbon'],low,.007)
    for side in (-1,1):
        head = [(.510,2.209),(.765,2.188),(.875,1.969),(.922,1.733),(.849,1.782),(.764,1.963),(.604,2.046)]
        deck_panel('Drop-shaped headlight pocket',car,side,head,m['black'],.022)
        mark_deck('Curved front running light',car,side,[(.575,2.179),(.747,2.144),(.842,1.958),(.891,1.809)],.014,m['lamp'],low)
        mark_deck('Inboard headlight element',car,side,[(.703,2.083),(.772,2.004),(.821,1.900)],.012,m['lamp'],low)
        fascia('Outer front radiator duct',car,1,symmetric([(.536,.267),(.56,.414),(.774,.48),(.788,.336),(.697,.226)],side),m['black'],.003)
        for i in range(3):
            fascia_line('Radiator duct vane',car,1,symmetric([(.578,.284+i*.037),(.742,.307+i*.043)],side),.008,m['carbon'],low,.008)
        fascia_line('Angular rear stop light',car,-1,symmetric([(.425,.621),(.707,.614),(.798,.596),(.796,.542)],side),.017,m['brake'],low,.009)
        fascia_line('Lower rear marker',car,-1,symmetric([(.635,.511),(.757,.519)],side),.009,m['brake'],low,.008)
        fascia('Reverse lens',car,-1,symmetric([(.485,.539),(.592,.539),(.592,.517),(.485,.517)],side),m['reverse'],.009)
        def inlet(z,v,d=.014):
            x,y,_ = flank(car,z,v,side)
            return x+side*d,y,z
        rim = [(-.966,.16),(-.757,.23),(-.291,.51),(-.059,.66),(-.489,.82),(-.781,.73),(-.919,.53)]
        patch('Recessed side intercooler inlet',lambda u,v: inlet(lerp(-.955,-.094,u),
              lerp(.18+.471*u,.51+.246*math.sin(math.pi*.68*u),v),.013),15 if low else 26,6 if low else 11,m['black'])
        side_line('Cooling inlet painted lip',car,side,rim,.013,m['paint'],low)
        for z in (-.872,-.767,-.667,-.553):
            tube('Side duct vane',[inlet(z,.37),inlet(z+.045,.56),inlet(z+.072,.695)],.009,m['carbon'])
        for i in range(5):
            z = 1.17+i*.104
            mark_deck('Front fender relief louver',car,side,[(.763,z),(.9,z-.038)],.009,m['black'],low)
        plate('Swan neck mount',[(side*.57,.718,rear+.334),(side*.57,.901,rear+.371),(side*.57,1.075,rear+.19),
              (side*.57,1.123,rear+.10),(side*.57,1.078,rear+.041),(side*.57,.946,rear+.234),
              (side*.57,.734,rear+.216)],.039,m['carbon'],lateral=True)
        plate('Rear aerofoil end plate',[(side*.894,1.015,rear+.042),(side*.894,1.079,rear+.030),
              (side*.894,1.130,rear+.247),(side*.894,1.088,rear+.343),(side*.894,1.012,rear+.293)],side*.025,m['carbon'],lateral=True)
    patch('Inverted carbon rear aerofoil',lambda u,v:((2*v-1)*lerp(.919,.887,u),1.062+.030*math.sin(u*math.pi)+.041*abs(2*v-1)**2,
          rear+.321-.281*u+.029*abs(2*v-1)),11 if low else 17,20 if low else 32,m['carbon'])
    splitter('Low carbon chin splitter',car,.889,.173,.082,m)
    for x in (-.67,-.43,-.245,.245,.43,.67):
        plate('Diffuser fence',[(x,.175,rear+.046),(x,.326,rear+.081),(x,.269,rear+.326),
              (x,.162,rear+.512)],.019,m['carbon'],lateral=True)
    for z in (-1.32,-1.414,-1.508,-1.602,-1.696):
        tube('Exposed engine cover heat vent',[(x,deck(car,x,z)+.011,z) for x in (-.537,-.35,0,.35,.537)],.018,m['carbon'])
    exhaust_ports(car,.066,m)


def tire(name, at, radius, width, low, mat, parent):
    profile = [(-.444,.588),(-.479,.784),(-.5,.862),(-.473,.933),(-.404,.977),(-.277,.996),
               (-.127,1),(0,1),(.127,1),(.277,.996),(.404,.977),(.473,.933),(.5,.862),(.479,.784),(.444,.588)]
    sides = 36 if low else 64
    n = len(profile)
    vertices = []
    faces = []
    for i in range(sides):
        y,z = math.sin(i*math.tau/sides),math.cos(i*math.tau/sides)
        vertices.extend(at(x*width,y*r*radius,z*r*radius) for x,r in profile)
        for j in range(n):
            i1,j1 = (i+1)%sides,(j+1)%n
            faces.append((i*n+j,i1*n+j,i1*n+j1,i*n+j1))
    return mesh(name,vertices,faces,mat,parent=parent)


def wheel_spoke(name,at,angle,shape,mat,parent):
    vertices = []
    for axial, radius, sweep, width in shape:
        for local_x in (axial-.012,axial+.008):
            for local_y in (-width,width):
                y = radius*math.sin(angle+sweep)+local_y*math.cos(angle+sweep)
                z = radius*math.cos(angle+sweep)-local_y*math.sin(angle+sweep)
                vertices.append(at(local_x,y,z))
    faces = [(0,1,3,2)]
    for i in range(0,len(vertices)-4,4):
        faces.extend([(i,i+4,i+5,i+1),(i+1,i+5,i+7,i+3),
                      (i+3,i+7,i+6,i+2),(i+2,i+6,i+4,i)])
    n = len(vertices)
    faces.append((n-4,n-3,n-1,n-2))
    mesh(name,vertices,faces,mat,parent=parent)


def wheels(car,low,m):
    radius = car.tire_radius
    for i,(axle,axle_name) in enumerate(((car.front_axle,'Front'),(car.rear_axle,'Rear'))):
        width = car.tire_width[i]
        face = width*.5-.014
        rim_radius = radius*(.738 if car is ARGENT else .665 if car is TEMPEST else .746)
        spoke_count = 7 if car is ARGENT else 6 if car is TEMPEST else 10
        for side,suffix in ((-1,'L'),(1,'R')):
            center = (side*car.wheel_track[i],radius,axle)
            pivot = bpy.data.objects.new(f'Wheel{axle_name}{suffix}',None)
            bpy.context.collection.objects.link(pivot)
            pivot.location = point(center)
            bpy.context.view_layer.update()

            def at(x,y=0,z=0):
                return (center[0]+side*x,center[1]+y,center[2]+z)

            tire('Radial tire carcass',at,radius,width,low,m['tire'],pivot)
            disk('Dark wheel barrel',at(-width*.07),rim_radius-.008,width*.68,m['black'],pivot)
            torus('Machined outer wheel lip',at(face),rim_radius,.014,m['rim'],pivot)
            if not low:
                torus('Molded sidewall ring',at(width*.493),radius*.858,.0035,m['tire_detail'],pivot)
            disk('Floating brake rotor',at(face-.043),rim_radius*.852,.012,m['rotor'],pivot)
            disk('Centre hub',at(face+.008),rim_radius*.269,.035,m['rim'],pivot)
            if car is PEREGRINE:
                disk('Single lock',at(face+.029),.032,.011,m['bright'],pivot)
            else:
                for j in range(5):
                    a = j*math.tau/5
                    disk('Disc drill',at(face+.028,.039*math.sin(a),.039*math.cos(a)),.0055,.011,m['black'],pivot)
            caliper = box('BrakePad fixed',(.043,.113,.078),at(face-.035,.064,-rim_radius*.727),m['caliper'],.015,pivot)
            caliper.rotation_euler.x = math.radians(25)
            for j in range(spoke_count):
                angle = j*math.tau/spoke_count
                if car is ARGENT:
                    for branch in (-1,1):
                        wheel_spoke('Split floating spoke',at,angle,[(face+.01,.052,branch*.09,.012),
                                    (face+.004,rim_radius*.56,branch*.087+.05,.012),
                                    (face,rim_radius*.982,branch*.144+.067,.010)],m['rim'],pivot)
                elif car is TEMPEST:
                    wheel_spoke('Rally web spoke',at,angle,[(face+.005,.05,.02,.016),
                                (face+.005,rim_radius*.57,.09,.022),(face,rim_radius*.977,.105,.016)],m['rim'],pivot)
                else:
                    wheel_spoke('Sculpted monoblock spoke',at,angle,[(face+.008,.053,-.102,.012),
                                (face-.008,rim_radius*.54,.025,.011),(face,rim_radius*.98,.137,.009)],m['rim'],pivot)
                if not low and car is not TEMPEST:
                    for offset in (0,.21):
                        a = angle+offset
                        disk('Disc drill',at(face-.036,rim_radius*.734*math.sin(a),rim_radius*.734*math.cos(a)),
                             .0048,.003,m['black'],pivot)
            if not low:
                for j in range(35):
                    angle = j*math.tau/35
                    tread = [(-.33,.99,-.015),(-.19,1.001,-.038),(-.055,1.001,.008),
                             (.09,1.001,-.027),(.205,1.001,.020),(.33,.99,.009)]
                    tube('Tread incision',[at(q*width,r*radius*math.sin(angle+a),r*radius*math.cos(angle+a))
                                          for q,r,a in tread],.0025,m['tire_detail'],pivot)


def colors(car):
    return {
        'paint': material('Paint 1',car.metal,.72,.26),
        'glass': material('Glass',(.051,.090,.112),.31,.11),
        'black': material('Grille',(.008,.011,.015),.26,.52),
        'carbon': material('Carbon',(.023,.032,.042),.44,.35),
        'flare': material('Satin anthracite trim',(.053,.062,.067),.53,.39),
        'bright': material('Satin Brightwork',(.51,.59,.63),.86,.24),
        'interior': material('Interior',(.033,.045,.061),.07,.75),
        'textile': material('Cabin textile',car.textile,.03,.79),
        'display': material('Instruments',(.077,.322,.399),.19,.26,(.056,.22,.32)),
        'harness': material('Woven harness',(.66,.061,.034),.04,.61),
        'lens': material('Headlamp optics',(.073,.105,.139),.54,.25),
        'lamp': material('Headlight',(.65,.81,1),.2,.22,(.62,.84,1)),
        'brake': material('Brakelight',(.61,.008,.029),.17,.23,(.94,.018,.042)),
        'reverse': material('Reverse',(.56,.65,.68),.17,.21),
        'tire': material('Tire',(.012,.015,.018),.03,.88),
        'tire_detail': material('Tire relief',(.008,.011,.013),.03,.82),
        'rim': material('Rim2',(.35,.405,.475),.84,.24),
        'rotor': material('Floating brake rotor',(.24,.257,.276),.48,.55),
        'caliper': material('Brake caliper',(.76,.23,.025) if car is TEMPEST else (.65,.052,.035),.34,.27),
    }


def bounds(objects):
    minimum = [math.inf]*3
    maximum = [-math.inf]*3
    for ob in objects:
        for vertex in ob.data.vertices:
            x,z,y = ob.matrix_world @ vertex.co
            for i,value in enumerate((x,y,-z)):
                minimum[i] = min(minimum[i],value)
                maximum[i] = max(maximum[i],value)
    return [round(value,4) for value in minimum], [round(value,4) for value in maximum]


def build(car,detail,low):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    primitives.LOW = low
    m = colors(car)
    shell(car,low,m)
    canopy(car,low,m)
    cockpit(car,low,m)
    detail(car,low,m)
    wheels(car,low,m)
    bpy.context.view_layer.update()
    filename = f'{car.id}{"-lod" if low else ""}.glb'
    path = ROOT / 'public/assets' / filename
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_animations=False,
                            export_cameras=False,export_lights=False,export_yup=True,export_extras=False)
    models = [o for o in bpy.data.objects if o.type == 'MESH']
    return {
        'file': 'assets/'+filename,
        'bytes': path.stat().st_size,
        'triangles': sum(len(poly.vertices)-2 for ob in models for poly in ob.data.polygons),
        'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
        'bounds': bounds(models),
        'paintBounds': bounds([ob for ob in models if m['paint'] in ob.data.materials.values()]),
    }


def main():
    vehicles = []
    for car, detail in ((ARGENT,argent_details),(TEMPEST,tempest_details),(PEREGRINE,peregrine_details)):
        assets = [build(car,detail,low) for low in (False, True)]
        vehicles.append({
            'id': car.id,
            'name': car.name,
            'description': car.coachwork,
            'paint': car.color,
            'cockpitMount': car.cockpit,
            'bonnetMount': car.bonnet,
            'exhaust': car.exhaust,
            'wheelRadius': car.tire_radius,
            'frontAxle': car.front_axle,
            'rearAxle': car.rear_axle,
            'assets': assets,
        })
    metadata = {
        'name': 'APEX RUSH Phase 5 GT cars',
        'author': 'APEX RUSH project',
        'license': 'CC0-1.0',
        'source': 'scripts/build-phase5-gt-cars.py',
        'description': 'Original body, cabin and wheel geometry and materials. All variants use four wheel pivots, fixed brake calipers, emissive lamps, and separate showroom and race meshes.',
        'vehicles': vehicles,
    }
    (ROOT / 'public/licenses/phase5-gt-cars.json').write_text(json.dumps(metadata,indent=2)+'\n')


if __name__ == '__main__':
    main()
