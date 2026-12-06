import * as tar from 'tar'
import { Readable } from 'node:stream'
import getJvData from '../src/get_jv_data'
import FsWrapper from '../src/wrapper/fs_wrapper'
import AwsS3 from '../src/awss3'

vitest.mock('../src/wrapper/fs_wrapper')
vitest.mock('../src/awss3')
vitest.mock('tar')

type Entry = { path: string, size: number }

function mockExtract (entries: Entry[]) {
  return vitest.spyOn(tar, 'x')
    .mockImplementation(async (options) => {
      for (const { path, size } of entries) {
        options.filter?.(path, { size } as tar.ReadEntry)
      }
    })
}

describe('get_jv_data', () => {
  beforeEach(() => {
    vitest.resetAllMocks()
  })

  it('getJvData', async () => {
    const mkdtempMock = vitest.spyOn(FsWrapper, 'mkdtemp')
      .mockResolvedValue('/TEMPDIR')
    const objectStream = Readable.from([Buffer.from('OBJECT')])
    const getObjectMock = vitest.spyOn(AwsS3, 'getObject')
      .mockResolvedValue(objectStream)
    const untarMock = mockExtract([
      { path: 'properties', size: 100 },
      { path: 'data', size: 100 },
    ])
    const readFileStringMock = vitest.spyOn(FsWrapper, 'readFileString')
      .mockResolvedValue('{"JvlinkVersion":"1234"}')
    const readFileBufferMock = vitest.spyOn(FsWrapper, 'readFileBuffer')
      .mockResolvedValue(Buffer.from('DATA'))
    const result = await getJvData('BUCKET', 'KEY')
    expect(mkdtempMock).toHaveBeenCalledTimes(1)
    expect(mkdtempMock).toHaveBeenCalledWith(expect.stringMatching(/^\/.+\/jvdata-$/))
    expect(getObjectMock).toHaveBeenCalledTimes(1)
    expect(getObjectMock).toHaveBeenCalledWith('BUCKET', 'KEY')
    expect(untarMock).toHaveBeenCalledTimes(1)
    expect(untarMock).toHaveBeenCalledWith(expect.objectContaining({ input: objectStream, cwd: '/TEMPDIR' }))
    expect(readFileStringMock).toHaveBeenCalledTimes(1)
    expect(readFileStringMock).toHaveBeenCalledWith('/TEMPDIR/properties', 'utf-8')
    expect(readFileBufferMock).toHaveBeenCalledTimes(1)
    expect(readFileBufferMock).toHaveBeenCalledWith('/TEMPDIR/data')
    expect(result).toEqual({
      jvlinkVersion: '1234',
      data: expect.any(Buffer),
    })
    expect(result.data.toString()).toBe('DATA')
  })

  it('getJvData: Bad properties format.', async () => {
    vitest.spyOn(FsWrapper, 'mkdtemp')
      .mockResolvedValue('/TEMPDIR')
    vitest.spyOn(AwsS3, 'getObject')
      .mockResolvedValue(Readable.from([Buffer.from('OBJECT')]))
    mockExtract([
      { path: 'properties', size: 100 },
      { path: 'data', size: 100 },
    ])
    vitest.spyOn(FsWrapper, 'readFileString')
      .mockResolvedValue('{"badformat":"1234"}')
    await expect(() => getJvData('BUCKET', 'KEY')).rejects.toThrow()
  })

  it('getJvData: ファイル数が多すぎる.', async () => {
    vitest.spyOn(FsWrapper, 'mkdtemp')
      .mockResolvedValue('/TEMPDIR')
    vitest.spyOn(AwsS3, 'getObject')
      .mockResolvedValue(Readable.from([Buffer.from('OBJECT')]))
    mockExtract([
      { path: 'properties', size: 100 },
      { path: 'data', size: 100 },
      { path: 'unknown', size: 100 },
    ])
    await expect(() => getJvData('BUCKET', 'KEY')).rejects.toThrow('Reached max. number of files')
  })

  it('getJvData: ファイルが大きすぎる.', async () => {
    vitest.spyOn(FsWrapper, 'mkdtemp')
      .mockResolvedValue('/TEMPDIR')
    vitest.spyOn(AwsS3, 'getObject')
      .mockResolvedValue(Readable.from([Buffer.from('OBJECT')]))
    mockExtract([
      { path: 'properties', size: 100 },
      { path: 'data', size: 1 * 1000 * 1000 - 99 },
    ])
    await expect(() => getJvData('BUCKET', 'KEY')).rejects.toThrow('Reached max. size')
  })
})
