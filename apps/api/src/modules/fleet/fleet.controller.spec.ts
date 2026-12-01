import 'reflect-metadata';
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Prisma } from '@aar/database';
import type { Driver, DriverSalaryHistory, Vehicle } from '@aar/database';
import { FleetController } from './fleet.controller';
import type {
  AddSalaryHistoryDto,
  CreateDriverInput,
  DriverDetail,
  DriverListQuery,
  DriverWithRelations,
  DriversService,
  UpdateDriverInput,
} from './drivers.service';
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  VehicleAssignmentHistoryEntry,
  VehicleDetail,
  VehicleListQuery,
  VehicleWithDriver,
  VehiclesService,
} from './vehicles.service';

interface VehiclesServiceMock {
  findAll: ReturnType<typeof mock.fn>;
  findOne: ReturnType<typeof mock.fn>;
  create: ReturnType<typeof mock.fn>;
  update: ReturnType<typeof mock.fn>;
  remove: ReturnType<typeof mock.fn>;
  getAssignmentHistory: ReturnType<typeof mock.fn>;
}

interface DriversServiceMock {
  findAll: ReturnType<typeof mock.fn>;
  findOne: ReturnType<typeof mock.fn>;
  create: ReturnType<typeof mock.fn>;
  update: ReturnType<typeof mock.fn>;
  remove: ReturnType<typeof mock.fn>;
  getSalaryHistory: ReturnType<typeof mock.fn>;
  addSalaryHistory: ReturnType<typeof mock.fn>;
}

function createHarness() {
  const vehiclesService: VehiclesServiceMock = {
    findAll: mock.fn(),
    findOne: mock.fn(),
    create: mock.fn(),
    update: mock.fn(),
    remove: mock.fn(),
    getAssignmentHistory: mock.fn(),
  };
  const driversService: DriversServiceMock = {
    findAll: mock.fn(),
    findOne: mock.fn(),
    create: mock.fn(),
    update: mock.fn(),
    remove: mock.fn(),
    getSalaryHistory: mock.fn(),
    addSalaryHistory: mock.fn(),
  };

  const controller = new FleetController(
    vehiclesService as unknown as VehiclesService,
    driversService as unknown as DriversService,
  );

  return { controller, vehiclesService, driversService };
}

function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  const now = new Date('2026-04-01T08:00:00.000Z');
  return {
    id: 'veh-34-aar-102',
    plate: '34 AAR 102',
    plateKey: '34AAR102',
    currentDriverId: 'drv-ahmet',
    description: 'Mercedes Actros 1848',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeVehicleWithDriver(
  overrides: Partial<VehicleWithDriver> = {},
): VehicleWithDriver {
  return {
    ...makeVehicle(),
    currentDriver: {
      id: 'drv-ahmet',
      name: 'Ahmet Kaya',
      phone: '0532 410 22 11',
    },
    ...overrides,
  };
}

function makeVehicleDetail(
  overrides: Partial<VehicleDetail> = {},
): VehicleDetail {
  return {
    ...makeVehicleWithDriver(),
    assignmentHistory: [],
    ...overrides,
  };
}

function makeDriver(overrides: Partial<Driver> = {}): Driver {
  const now = new Date('2026-04-01T08:00:00.000Z');
  return {
    id: 'drv-ahmet',
    name: 'Ahmet Kaya',
    normalizedName: 'ahmet kaya',
    phone: '0532 410 22 11',
    licenseClass: 'CE',
    startDate: new Date('2025-01-15T00:00:00.000Z'),
    currentSalary: new Prisma.Decimal(42500),
    payDay: 5,
    firstAutoPeriod: '2025-02',
    endDate: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeDriverWithRelations(
  overrides: Partial<DriverWithRelations> = {},
): DriverWithRelations {
  return {
    ...makeDriver(),
    currentVehicle: {
      id: 'veh-34-aar-102',
      plate: '34 AAR 102',
      plateKey: '34AAR102',
    },
    ...overrides,
  };
}

function makeDriverDetail(overrides: Partial<DriverDetail> = {}): DriverDetail {
  return {
    ...makeDriverWithRelations(),
    salaryHistory: [],
    ...overrides,
  };
}

describe('FleetController', () => {
  it('registers both root and fleet controller paths in PATH_METADATA', () => {
    const controllerPaths = Reflect.getMetadata(PATH_METADATA, FleetController);
    assert.deepEqual(controllerPaths, ['', 'fleet']);

    assert.equal(
      Reflect.getMetadata(PATH_METADATA, FleetController.prototype.findAllVehicles),
      'vehicles',
    );
    assert.equal(
      Reflect.getMetadata(PATH_METADATA, FleetController.prototype.findAllDrivers),
      'drivers',
    );
  });

  describe('vehicle endpoints', () => {
    it('delegates findAllVehicles to vehiclesService.findAll', async () => {
      const { controller, vehiclesService } = createHarness();
      const query: VehicleListQuery = {
        search: '34 AAR',
        unassignedOnly: false,
        page: 1,
        limit: 50,
      };
      const expected = [makeVehicleWithDriver()];
      vehiclesService.findAll.mock.mockImplementationOnce(async () => expected);

      const result = await controller.findAllVehicles(query);

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.findAll.mock.callCount(), 1);
      assert.deepEqual(vehiclesService.findAll.mock.calls[0]?.arguments, [query]);
    });

    it('delegates findOneVehicle to vehiclesService.findOne', async () => {
      const { controller, vehiclesService } = createHarness();
      const expected = makeVehicleDetail();
      vehiclesService.findOne.mock.mockImplementationOnce(async () => expected);

      const result = await controller.findOneVehicle('veh-34-aar-102');

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.findOne.mock.callCount(), 1);
      assert.deepEqual(vehiclesService.findOne.mock.calls[0]?.arguments, [
        'veh-34-aar-102',
      ]);
    });

    it('propagates errors from vehiclesService.findOne', async () => {
      const { controller, vehiclesService } = createHarness();
      vehiclesService.findOne.mock.mockImplementationOnce(async () => {
        throw new NotFoundException('Araç bulunamadı.');
      });

      await assert.rejects(
        () => controller.findOneVehicle('missing-vehicle'),
        NotFoundException,
      );
    });

    it('delegates createVehicle to vehiclesService.create', async () => {
      const { controller, vehiclesService } = createHarness();
      const dto: CreateVehicleInput = {
        plate: '34 AAR 102',
        currentDriverId: 'drv-ahmet',
        description: 'Mercedes Actros 1848',
      };
      const expected = makeVehicleDetail();
      vehiclesService.create.mock.mockImplementationOnce(async () => expected);

      const result = await controller.createVehicle(dto);

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.create.mock.callCount(), 1);
      assert.deepEqual(vehiclesService.create.mock.calls[0]?.arguments, [dto]);
    });

    it('delegates updateVehicle to vehiclesService.update', async () => {
      const { controller, vehiclesService } = createHarness();
      const dto: UpdateVehicleInput = {
        currentDriverId: null,
        description: 'Bakımda',
      };
      const expected = makeVehicleDetail({
        currentDriverId: null,
        currentDriver: null,
        description: 'Bakımda',
      });
      vehiclesService.update.mock.mockImplementationOnce(async () => expected);

      const result = await controller.updateVehicle('veh-34-aar-102', dto);

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.update.mock.callCount(), 1);
      assert.deepEqual(vehiclesService.update.mock.calls[0]?.arguments, [
        'veh-34-aar-102',
        dto,
      ]);
    });

    it('delegates removeVehicle to vehiclesService.remove', async () => {
      const { controller, vehiclesService } = createHarness();
      const expected = makeVehicle();
      vehiclesService.remove.mock.mockImplementationOnce(async () => expected);

      const result = await controller.removeVehicle('veh-34-aar-102');

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.remove.mock.callCount(), 1);
      assert.deepEqual(vehiclesService.remove.mock.calls[0]?.arguments, [
        'veh-34-aar-102',
      ]);
    });

    it('delegates getVehicleHistory to vehiclesService.getAssignmentHistory', async () => {
      const { controller, vehiclesService } = createHarness();
      const expected: VehicleAssignmentHistoryEntry[] = [
        {
          id: 'hist-1',
          vehicleId: 'veh-34-aar-102',
          driverId: 'drv-ahmet',
          effectiveFrom: new Date('2026-03-01T00:00:00.000Z'),
          note: 'İlk zimmet',
          createdAt: new Date('2026-03-01T09:00:00.000Z'),
          driver: {
            id: 'drv-ahmet',
            name: 'Ahmet Kaya',
            phone: '0532 410 22 11',
          },
        },
      ];
      vehiclesService.getAssignmentHistory.mock.mockImplementationOnce(
        async () => expected,
      );

      const result = await controller.getVehicleHistory('veh-34-aar-102');

      assert.deepEqual(result, expected);
      assert.equal(vehiclesService.getAssignmentHistory.mock.callCount(), 1);
      assert.deepEqual(
        vehiclesService.getAssignmentHistory.mock.calls[0]?.arguments,
        ['veh-34-aar-102'],
      );
    });
  });

  describe('driver endpoints', () => {
    it('delegates findAllDrivers to driversService.findAll', async () => {
      const { controller, driversService } = createHarness();
      const query: DriverListQuery = {
        search: 'Ahmet',
        activeOnly: true,
        page: 1,
        limit: 50,
      };
      const expected = [makeDriverWithRelations()];
      driversService.findAll.mock.mockImplementationOnce(async () => expected);

      const result = await controller.findAllDrivers(query);

      assert.deepEqual(result, expected);
      assert.equal(driversService.findAll.mock.callCount(), 1);
      assert.deepEqual(driversService.findAll.mock.calls[0]?.arguments, [query]);
    });

    it('delegates findOneDriver to driversService.findOne', async () => {
      const { controller, driversService } = createHarness();
      const expected = makeDriverDetail();
      driversService.findOne.mock.mockImplementationOnce(async () => expected);

      const result = await controller.findOneDriver('drv-ahmet');

      assert.deepEqual(result, expected);
      assert.equal(driversService.findOne.mock.callCount(), 1);
      assert.deepEqual(driversService.findOne.mock.calls[0]?.arguments, [
        'drv-ahmet',
      ]);
    });

    it('propagates errors from driversService.findOne', async () => {
      const { controller, driversService } = createHarness();
      driversService.findOne.mock.mockImplementationOnce(async () => {
        throw new NotFoundException('Sürücü bulunamadı.');
      });

      await assert.rejects(
        () => controller.findOneDriver('missing-driver'),
        NotFoundException,
      );
    });

    it('delegates createDriver to driversService.create', async () => {
      const { controller, driversService } = createHarness();
      const dto: CreateDriverInput = {
        name: 'Murat Demir',
        phone: '0535 204 88 90',
        licenseClass: 'CE',
        currentSalary: 45000,
        payDay: 1,
      };
      const expected = makeDriverDetail({
        id: 'drv-murat',
        name: 'Murat Demir',
        normalizedName: 'murat demir',
      });
      driversService.create.mock.mockImplementationOnce(async () => expected);

      const result = await controller.createDriver(dto);

      assert.deepEqual(result, expected);
      assert.equal(driversService.create.mock.callCount(), 1);
      assert.deepEqual(driversService.create.mock.calls[0]?.arguments, [dto]);
    });

    it('delegates updateDriver to driversService.update', async () => {
      const { controller, driversService } = createHarness();
      const dto: UpdateDriverInput = {
        phone: '0532 999 10 20',
        currentSalary: 48000,
      };
      const expected = makeDriverDetail({
        phone: '0532 999 10 20',
        currentSalary: new Prisma.Decimal(48000),
      });
      driversService.update.mock.mockImplementationOnce(async () => expected);

      const result = await controller.updateDriver('drv-ahmet', dto);

      assert.deepEqual(result, expected);
      assert.equal(driversService.update.mock.callCount(), 1);
      assert.deepEqual(driversService.update.mock.calls[0]?.arguments, [
        'drv-ahmet',
        dto,
      ]);
    });

    it('delegates removeDriver to driversService.remove', async () => {
      const { controller, driversService } = createHarness();
      const expected = makeDriver();
      driversService.remove.mock.mockImplementationOnce(async () => expected);

      const result = await controller.removeDriver('drv-ahmet');

      assert.deepEqual(result, expected);
      assert.equal(driversService.remove.mock.callCount(), 1);
      assert.deepEqual(driversService.remove.mock.calls[0]?.arguments, [
        'drv-ahmet',
      ]);
    });

    it('delegates getDriverSalaryHistory to driversService.getSalaryHistory', async () => {
      const { controller, driversService } = createHarness();
      const expected: DriverSalaryHistory[] = [
        {
          id: 'sal-1',
          driverId: 'drv-ahmet',
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
          salary: new Prisma.Decimal(42500),
          createdAt: new Date('2026-01-01T09:00:00.000Z'),
        },
      ];
      driversService.getSalaryHistory.mock.mockImplementationOnce(
        async () => expected,
      );

      const result = await controller.getDriverSalaryHistory('drv-ahmet');

      assert.deepEqual(result, expected);
      assert.equal(driversService.getSalaryHistory.mock.callCount(), 1);
      assert.deepEqual(
        driversService.getSalaryHistory.mock.calls[0]?.arguments,
        ['drv-ahmet'],
      );
    });

    it('delegates addDriverSalaryHistory to driversService.addSalaryHistory', async () => {
      const { controller, driversService } = createHarness();
      const dto: AddSalaryHistoryDto = {
        effectiveFrom: '2026-07-01',
        salary: 50000,
      };
      const expected: DriverSalaryHistory = {
        id: 'sal-2',
        driverId: 'drv-ahmet',
        effectiveFrom: new Date('2026-07-01T00:00:00.000Z'),
        salary: new Prisma.Decimal(50000),
        createdAt: new Date('2026-07-01T08:00:00.000Z'),
      };
      driversService.addSalaryHistory.mock.mockImplementationOnce(
        async () => expected,
      );

      const result = await controller.addDriverSalaryHistory('drv-ahmet', dto);

      assert.deepEqual(result, expected);
      assert.equal(driversService.addSalaryHistory.mock.callCount(), 1);
      assert.deepEqual(
        driversService.addSalaryHistory.mock.calls[0]?.arguments,
        ['drv-ahmet', dto],
      );
    });
  });
});
